import type { DataSource } from "typeorm";
import { UseLayer } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import { Effect } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { dataSource } from "../runtime/data-source.js";

/** `name` selects the connection; omitted, it is the default connection. */
type TypeOrmStatics = { readonly name?: string } | undefined;

/** Initializes a `DataSource` it did not find open and destroys only that one at shutdown. */
function acquire(source: DataSource) {
  // @effect-diagnostics-next-line unknownInEffectCatch:off
  const opened = Effect.tryPromise({
    try: async () => {
      const owned = !source.isInitialized;
      if (owned) {
        await source.initialize();
      }
      return { source, owned };
    },
    catch: (error) => error,
  });
  return Effect.acquireRelease(opened, ({ source, owned }) =>
    owned && source.isInitialized
      ? Effect.orDie(
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.tryPromise({ try: () => source.destroy(), catch: (error) => error }),
        )
      : Effect.void,
  ).pipe(Effect.map(({ source }) => source));
}

/** The `DataSource`, or a generator that reads what it needs and returns one the host built. */
export const UseTypeOrm = createDecorator<DataSource, TypeOrmStatics>({
  name: "UseTypeOrm",
  input: "options-first",
  decorate: (options, statics) => [
    UseLayer({
      token: dataSource(statics?.name ?? defaultConnection), // an invalid name fails at decoration
      *use() {
        return yield* acquire(yield* options);
      },
    }),
  ],
});
