import type { Effect, Schema } from "effect";
import type { Persistence } from "effect/persistence";
import type { CacheError } from "../errors/cache-error.js";

export interface CacheAdapter {
  readonly persistence: Persistence.Persistence["Service"];
}

export type CacheKind = "effect" | "promise";

export interface CacheConfiguration<Args extends readonly unknown[], A> {
  readonly namespace: string;
  readonly ttl: number;
  readonly key: (...args: Args) => readonly string[];
  readonly schema: Schema.Codec<A, unknown>;
  readonly localCapacity?: number;
  readonly localTtl?: number;
}

export interface CacheHandle<Args extends readonly unknown[], A, E = never, R = never> {
  readonly get: (...args: Args) => Effect.Effect<A, E | CacheError, R>;
  readonly invalidate: (...args: Args) => Effect.Effect<void, CacheError>;
}

declare const cachePolicyType: unique symbol;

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

export interface CacheOptions<Args extends readonly unknown[], A, E, R> {
  readonly adapter: CacheAdapter;
  readonly policy: CacheConfiguration<Args, A>;
  readonly load: (...args: Args) => Effect.Effect<A, E, R>;
}
