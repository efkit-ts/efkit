import type { LazyGenerator } from "./core.js";

/**
 * Options as given to a decorator; `yield* options` inside a factory gives the resolved value.
 *
 * @typeParam T - The resolved option value type, whether supplied directly or by a generator.
 */
export interface Lazy<T> extends Iterable<unknown, T, unknown> {
  /** The value when the input was a plain value; undefined for a generator. */
  readonly known: { readonly value: T } | undefined;
}

/**
 * Options for a module (`X.configure(options)`) or a decorator: the value itself, or a generator
 * that reads what it needs with `yield* serviceKey(Token)` and returns the value.
 */
export type LazyOptions<T> = T | LazyGenerator<T> | Lazy<T>;
