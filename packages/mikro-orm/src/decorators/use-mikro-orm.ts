import type { Options } from "@mikro-orm/core";
import { UseLayer, serviceKey } from "@efkit/core";
import { createDecorator, lazy } from "@efkit/core/extension";
import { EntityManager, MikroORM, RequestContext } from "@mikro-orm/core";
import { Effect } from "effect";
import { MikroOrmDatabase } from "../services/mikro-orm-database.js";

type MikroOrmOptions = Partial<Options>;

async function initialize(options: MikroOrmOptions): Promise<MikroOrmDatabase> {
  if (options.allowGlobalContext || options.context) {
    throw new TypeError("MikroORM requires its isolated request context and no global context");
  }
  const orm = await MikroORM.init({
    ...options,
    ...(options.discovery ? { discovery: { ...options.discovery } } : {}),
    ...(options.extensions ? { extensions: [...options.extensions] } : {}),
    ...(options.metadataCache ? { metadataCache: { ...options.metadataCache } } : {}),
    allowGlobalContext: false,
    context: (name) => RequestContext.getEntityManager(name),
  });
  if (orm.config.get("allowGlobalContext")) {
    await orm.close();
    throw new TypeError("MikroORM global context must be disabled");
  }
  return new MikroOrmDatabase(orm);
}

/** The options, or a generator that reads what it needs. */
export const UseMikroOrm = createDecorator<MikroOrmOptions, undefined>({
  name: "UseMikroOrm",
  input: "options-first",
  decorate: (options) => [
    UseLayer({
      token: MikroOrmDatabase,
      *use() {
        const values = yield* lazy(options);
        return yield* Effect.acquireRelease(
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.tryPromise({
            try: () => initialize(values),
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
  ],
});
