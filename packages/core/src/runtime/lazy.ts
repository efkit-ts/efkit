import type { LazyGenerator } from "../types/core.js";
import type { Lazy } from "../types/lazy-options.js";
import { classifyInput } from "./classify-input.js";
import { isLazy, type LazyInput } from "./is-lazy.js";
import { LAZY } from "./lazy-brand.js";

/**
 * The handle a decorator keeps for its options: the input as given, and `known` when it is already
 * a value. `yield* options` inside a factory gives the resolved value.
 */
export function lazy<T>(input: T | LazyGenerator<T> | Lazy<T>): Lazy<T> {
  if (isLazy(input)) {
    return input as Lazy<T>;
  }
  const classified = classifyInput(input, "options");
  const handle: Lazy<T> & LazyInput<T> = Object.freeze({
    [LAZY]: input as LazyGenerator<T>,
    known: classified.kind === "value" ? { value: classified.value as T } : undefined,
    *[Symbol.iterator](): Generator<unknown, T, unknown> {
      return (yield this) as T;
    },
  });
  return handle;
}
