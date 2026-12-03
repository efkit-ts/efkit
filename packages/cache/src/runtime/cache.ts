import type { Scope } from "effect";
import { Effect } from "effect";
import type { CacheError } from "../errors/cache-error.js";
import type { CacheHandle, CacheOptions } from "../types/cache.js";
import { makePolicyHandle } from "./policy-handle.js";

export function cache<Args extends readonly unknown[], A, E, R>(
  options: CacheOptions<Args, A, E, R>,
): Effect.Effect<CacheHandle<Args, A, E, R>, CacheError, Scope.Scope> {
  return Effect.map(
    makePolicyHandle<Args, A, "effect", E, R>({ ...options, kind: "effect" }),
    (policy) => ({
      get: (...args: Args) => policy.getEffect(args, () => options.load(...args)),
      invalidate: policy.invalidate,
    }),
  );
}
