import type * as Effect from "effect/Effect";

export type InvocationResult<A = unknown> =
  | A
  | PromiseLike<InvocationResult<A>>
  | Effect.Effect<A, unknown, unknown>
  | Generator<unknown, A, unknown>
  | AsyncGenerator<unknown, A, unknown>;

export type InvocationValue<T> =
  T extends PromiseLike<infer A>
    ? InvocationValue<A>
    : T extends Effect.Effect<infer A, unknown, unknown>
      ? A
      : T extends Generator<unknown, infer A, unknown> | AsyncGenerator<unknown, infer A, unknown>
        ? A
        : T;

export type InvocationServices<T> =
  T extends PromiseLike<infer A>
    ? InvocationServices<A>
    : T extends Effect.Effect<unknown, unknown, infer R>
      ? R
      : T extends Generator<infer Y, unknown, unknown> | AsyncGenerator<infer Y, unknown, unknown>
        ? InvocationServices<Y>
        : never;
