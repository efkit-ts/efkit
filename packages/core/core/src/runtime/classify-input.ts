import * as Context from "effect/Context";
import type { LazyGenerator, ServiceClass } from "../types/core.js";
import { isLazy } from "./is-lazy.js";
import { LAZY } from "./lazy-brand.js";

export type ClassifiedInput<T = unknown> =
  | { readonly kind: "value"; readonly value: T }
  | { readonly kind: "class"; readonly service: ServiceClass<T> }
  | { readonly kind: "factory"; readonly run: LazyGenerator<T> };

const generator = Object.getPrototypeOf(function* () {});
const asyncGenerator = Object.getPrototypeOf(async function* () {});

/**
 * Decides once what an input is. A generator or async generator function is a factory; in the
 * `use` position a class is a class provider; anything else is the value, functions and
 * Effects included. A factory's result is never classified again.
 */
export function classifyInput<T>(input: T, position: "use" | "options"): ClassifiedInput<T> {
  // A `Lazy` handle is a factory, unless it holds a known value.
  if (isLazy(input)) {
    return input.known
      ? { kind: "value", value: input.known.value as T }
      : { kind: "factory", run: input[LAZY] as LazyGenerator<T> };
  }
  if (typeof input === "function" && !Context.isKey(input)) {
    const prototype = Object.getPrototypeOf(input);
    if (prototype === generator || prototype === asyncGenerator) {
      return { kind: "factory", run: input as LazyGenerator<T> };
    }
    if (position === "use" && /^class[\s{]/.test(Function.prototype.toString.call(input))) {
      return { kind: "class", service: input as ServiceClass<T> };
    }
  }
  return { kind: "value", value: input };
}
