import type { Options } from "@mikro-orm/core";
import { DIContainer, UseLayer, serviceKey } from "@efkit/core";
import { createDecorator, lazy } from "@efkit/core/extension";
import { EntityManager, MikroORM, RequestContext } from "@mikro-orm/core";
import { Effect } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { requestManagerKey } from "../runtime/request-manager-key.js";
import { MikroOrmDatabase } from "../services/mikro-orm-database.js";

type MikroOrmOptions = Partial<Options>;
/** `name` selects the connection; omitted, it is the default connection. */
type MikroOrmStatics = { readonly name?: string } | undefined;

async function initialize(
  options: MikroOrmOptions,
  name: string,
  requestManager: () => Effect.Effect<EntityManager, unknown>,
): Promise<MikroOrmDatabase> {
  if (options.allowGlobalContext || options.context) {
    throw new TypeError("MikroORM requires its isolated request context and no global context");
  }
  if (options.contextName !== undefined) {
    throw new TypeError("Use the UseMikroOrm name option instead of contextName");
  }
  const orm = await MikroORM.init({
    ...options,
    ...(options.discovery ? { discovery: { ...options.discovery } } : {}),
    ...(options.extensions ? { extensions: [...options.extensions] } : {}),
    ...(options.metadataCache ? { metadataCache: { ...options.metadataCache } } : {}),
    allowGlobalContext: false,
    context: (context) => RequestContext.getEntityManager(context),
    contextName: name,
  });
  if (orm.config.get("allowGlobalContext")) {
    await orm.close();
    throw new TypeError("MikroORM global context must be disabled");
  }
  return new MikroOrmDatabase(orm, name, requestManager);
}

/** The options, or a generator that reads what it needs. */
export const UseMikroOrm = createDecorator<MikroOrmOptions, MikroOrmStatics>({
  name: "UseMikroOrm",
  input: "options-first",
  decorate: (options, statics) => {
    const name = statics?.name ?? defaultConnection;
    const key = MikroOrmDatabase.key(name); // an invalid name fails at decoration
    const decorators = [
      UseLayer({
        token: key,
        *use() {
          const values = yield* lazy(options);
          const container = yield* serviceKey(DIContainer);
          const requestManager = () =>
            container.resolve(name === defaultConnection ? EntityManager : requestManagerKey(name));
          return yield* Effect.acquireRelease(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({
              try: () => initialize(values, name, requestManager),
              catch: (error) => error,
            }),
            (database) =>
              Effect.orDie(
                // @effect-diagnostics-next-line unknownInEffectCatch:off
                Effect.tryPromise({ try: () => database.close(), catch: (error) => error }),
              ),
          );
        },
      }),
      // Every connection gets a request-scoped manager: one fork per operation, shared by the
      // services of that operation. The fork follows MikroORM's context, so inside a
      // `fork`/`transaction` callback it resolves to the callback's manager.
      UseLayer({
        token: requestManagerKey(name),
        lifetime: "request",
        *use() {
          return (yield* key).orm.em.fork({ useContext: true });
        },
        dispose: (manager) => manager.clear(),
      }),
    ];
    // The default connection keeps the class tokens every `serviceKey(EntityManager)` read uses.
    if (name === defaultConnection) {
      decorators.push(
        UseLayer({
          token: MikroOrmDatabase,
          *use() {
            return yield* MikroOrmDatabase.key();
          },
        }),
        UseLayer({
          token: MikroORM,
          *use() {
            return (yield* serviceKey(MikroOrmDatabase)).orm;
          },
        }),
        UseLayer({
          token: EntityManager,
          lifetime: "request",
          *use() {
            return yield* serviceKey(requestManagerKey());
          },
        }),
      );
    }
    return decorators;
  },
});
