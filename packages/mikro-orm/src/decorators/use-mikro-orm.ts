import type { Options } from "@mikro-orm/core";
import { UseLayer, serviceKey } from "@efkit/core";
import { createDecorator, lazy } from "@efkit/core/extension";
import { EntityManager, MikroORM, RequestContext } from "@mikro-orm/core";
import { Effect } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { MikroOrmDatabase } from "../services/mikro-orm-database.js";

type MikroOrmOptions = Partial<Options>;
/** `name` selects the connection; omitted, it is the default connection. */
type MikroOrmStatics = { readonly name?: string } | undefined;

async function initialize(options: MikroOrmOptions, name: string): Promise<MikroOrmDatabase> {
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
  return new MikroOrmDatabase(orm, name);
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
          return yield* Effect.acquireRelease(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({
              try: () => initialize(values, name),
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
          *use() {
            return (yield* serviceKey(MikroORM)).em;
          },
        }),
      );
    }
    return decorators;
  },
});
