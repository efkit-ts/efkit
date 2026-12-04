import type { Token } from "@efkit/core";
import type { LazyOptions } from "@efkit/core/extension";
import type { Options } from "@mikro-orm/core";
import { UseLayer } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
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

export function UseMikroOrm<const Deps extends readonly Token[] = []>(
  options: LazyOptions<MikroOrmOptions, Deps>,
) {
  const lazy = "useFactory" in options && typeof options.useFactory === "function";
  const factory: (...dependencies: never[]) => MikroOrmOptions = lazy
    ? (options.useFactory as (...dependencies: never[]) => MikroOrmOptions)
    : () => options as MikroOrmOptions;
  return applyDecorators(
    UseLayer({
      token: MikroOrmDatabase,
      inject: lazy ? (options.inject ?? []) : [],
      useEffect: (...dependencies: never[]) =>
        Effect.acquireRelease(
          Effect.tryPromise({
            try: () => initialize(factory(...dependencies)),
            catch: (error) => error,
          }),
          (database) =>
            Effect.orDie(
              Effect.tryPromise({ try: () => database.close(), catch: (error) => error }),
            ),
        ),
    }),
    UseLayer({
      token: MikroORM,
      inject: [MikroOrmDatabase],
      useFactory: (database: MikroOrmDatabase) => database.orm,
    }),
    UseLayer({
      token: EntityManager,
      inject: [MikroORM],
      useFactory: (orm: MikroORM) => orm.em,
    }),
  );
}
