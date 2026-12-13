import { UseLayer } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import { Effect } from "effect";
import type { DrizzleOptions } from "../types/drizzle.js";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { drizzleDatabase } from "../runtime/drizzle-database.js";

type DrizzleStatics = { readonly name?: string } | undefined;

function acquire(options: DrizzleOptions<unknown>) {
  const close = options.close;
  return Effect.acquireRelease(Effect.succeed(options), () =>
    close ? Effect.orDie(release(close)) : Effect.void,
  ).pipe(Effect.map((value) => value.database));
}

/** A rejected `close` is a defect that keeps the original error. */
function release(close: () => Promise<void> | void) {
  // @effect-diagnostics-next-line unknownInEffectCatch:off
  return Effect.tryPromise({ try: async () => close(), catch: (error) => error });
}

/** The options, or a generator that reads what it needs. */
export const UseDrizzle = createDecorator<DrizzleOptions<unknown>, DrizzleStatics>({
  name: "UseDrizzle",
  input: "options-first",
  decorate: (options, statics) => [
    UseLayer({
      token: drizzleDatabase(statics?.name ?? defaultConnection), // an invalid name fails at decoration
      *use() {
        return yield* acquire(yield* options);
      },
    }),
  ],
});
