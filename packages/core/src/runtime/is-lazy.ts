import type { LazyGenerator } from "../types/core.js";
import type { Lazy } from "../types/lazy-options.js";
import { LAZY } from "./lazy-brand.js";

/** A `Lazy` handle and the generator it holds when `known` is undefined. */
export interface LazyInput<T> {
  readonly [LAZY]: LazyGenerator<T>;
}

export function isLazy(value: unknown): value is Lazy<unknown> & LazyInput<unknown> {
  return typeof value === "object" && value !== null && LAZY in value;
}
