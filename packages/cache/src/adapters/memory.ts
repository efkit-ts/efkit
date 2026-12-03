import type { Token } from "@effex/core";
import type { AdapterDefinition } from "@effex/core/extension";
import { createToken } from "@effex/core";
import { Context, Effect, Layer } from "effect";
import { Persistence } from "effect/persistence";
import type { CacheAdapter } from "../types/cache.js";
import { memoryBacking } from "./memory-backing.js";

export function memory(
  options: { readonly capacity: number },
  token: Token<CacheAdapter> = createToken<CacheAdapter>("cache/memory"),
): AdapterDefinition<CacheAdapter> {
  if (!options || !Number.isSafeInteger(options.capacity) || options.capacity <= 0) {
    throw new TypeError("Cache memory capacity must be a positive safe integer");
  }
  const capacity = options.capacity;
  return {
    token,
    provider: {
      token,
      useEffect: () =>
        Effect.gen(function* () {
          const backing = yield* memoryBacking(capacity);
          const services = yield* Layer.build(
            Persistence.layer.pipe(
              Layer.provide(Layer.succeed(Persistence.BackingPersistence)(backing)),
            ),
          );
          return Object.freeze({ persistence: Context.get(services, Persistence.Persistence) });
        }),
    },
  };
}
