import type { Effect, Schema } from "effect";
import type { Persistence } from "effect/persistence";
import type { CacheError } from "../errors/cache-error.js";

export interface CacheAdapter {
  readonly persistence: Persistence.Persistence["Service"];
}

export type CacheKind = "effect" | "promise";

/** @typeParam A - The cached value after decoding with `schema`. */
export interface CacheConfiguration<Args extends readonly unknown[], A> {
  readonly namespace: string;
  readonly ttl: number;
  readonly key: (...args: Args) => readonly string[];
  readonly schema: Schema.Codec<A, unknown>;
  readonly localCapacity?: number;
  readonly localTtl?: number;
}

/** @typeParam A - The value returned by `get`. */
export interface CacheHandle<Args extends readonly unknown[], A, E = never, R = never> {
  readonly get: (...args: Args) => Effect.Effect<A, E | CacheError, R>;
  readonly invalidate: (...args: Args) => Effect.Effect<void, CacheError>;
}

declare const cachePolicyType: unique symbol;

/** @typeParam A - The result type of the operation this policy caches. */
export interface CachePolicy<
  Args extends readonly unknown[],
  A,
  Kind extends CacheKind,
  E = never,
  R = never,
> {
  readonly kind: Kind;
  readonly invalidate: (...args: Args) => Effect.Effect<void, CacheError>;
  readonly [cachePolicyType]?: {
    readonly args: (...args: Args) => void;
    readonly result: A;
    readonly error: E;
    readonly services: R;
  };
}

/**
 * @typeParam A - The value produced by `load` on a cache miss.
 * @typeParam E - The error type of `load`.
 * @typeParam R - The Effect services required by `load`.
 */
export interface CacheOptions<Args extends readonly unknown[], A, E, R> {
  readonly adapter: CacheAdapter;
  readonly policy: CacheConfiguration<Args, A>;
  readonly load: (...args: Args) => Effect.Effect<A, E, R>;
}
