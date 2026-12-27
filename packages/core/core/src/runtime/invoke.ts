import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type { InvocationServices, InvocationValue } from "../types/invocation.js";
import { call } from "./call.js";

interface InvocationIterator {
  next(value?: unknown): IteratorResult<unknown> | PromiseLike<IteratorResult<unknown>>;
  return(value?: unknown): IteratorResult<unknown> | PromiseLike<IteratorResult<unknown>>;
  throw(error?: unknown): IteratorResult<unknown> | PromiseLike<IteratorResult<unknown>>;
}

function isObject(value: unknown): value is object {
  return value !== null && (typeof value === "object" || typeof value === "function");
}

function isGenerator(value: unknown): value is InvocationIterator {
  return (
    isObject(value) &&
    "next" in value &&
    typeof value.next === "function" &&
    "return" in value &&
    typeof value.return === "function" &&
    "throw" in value &&
    typeof value.throw === "function" &&
    ((Symbol.iterator in value && typeof value[Symbol.iterator] === "function") ||
      (Symbol.asyncIterator in value && typeof value[Symbol.asyncIterator] === "function"))
  );
}

function isStep(value: unknown): value is IteratorResult<unknown> {
  return isObject(value) && (!("done" in value) || typeof value.done === "boolean");
}

function complete(value: unknown, onSuccess?: (value: unknown) => unknown) {
  return Effect.succeed(onSuccess ? onSuccess(value) : value);
}

function resolve(
  value: unknown,
  onSuccess?: (value: unknown) => unknown,
): Effect.Effect<unknown, unknown, unknown> {
  if (Effect.isEffect(value)) {
    return onSuccess ? Effect.map(value, onSuccess) : value;
  }
  if (isGenerator(value)) {
    const effect = generator(value);
    return onSuccess ? Effect.map(effect, onSuccess) : effect;
  }
  if (isObject(value) && "then" in value) {
    return Effect.flatMap(
      call(() => value),
      (result) =>
        Object.is(result, value) ? complete(result, onSuccess) : resolve(result, onSuccess),
    );
  }
  return complete(value, onSuccess);
}

function yielded(value: unknown): Effect.Effect<unknown, unknown, unknown> {
  if (Context.isKey(value)) {
    return Effect.service(value);
  }
  return resolve(value);
}

function generator(iterator: InvocationIterator): Effect.Effect<unknown, unknown, unknown> {
  let completed = false;
  const step = (method: "next" | "return", value?: unknown) =>
    Effect.flatMap(
      call(() => iterator[method](value)),
      (result) =>
        isStep(result)
          ? Effect.succeed(result)
          : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            Effect.fail(new TypeError("Generator methods must produce iterator results")),
    );
  const consume = (method: "next" | "return") =>
    Effect.gen(function* () {
      let state = yield* step(method);
      while (!state.done) {
        const value = yield* yielded(state.value);
        state = yield* step("next", value);
      }
      completed = true;
      return state.value;
    });
  return Effect.acquireUseRelease(
    Effect.succeed(iterator),
    () => consume("next"),
    () => (completed ? Effect.void : Effect.asVoid(consume("return"))),
  );
}

export function invoke<F extends () => unknown>(
  thunk: F,
): Effect.Effect<InvocationValue<ReturnType<F>>, unknown, InvocationServices<ReturnType<F>>>;
export function invoke<F extends () => unknown, B>(
  thunk: F,
  onSuccess: (value: InvocationValue<ReturnType<F>>) => B,
): Effect.Effect<B, unknown, InvocationServices<ReturnType<F>>>;
export function invoke(
  thunk: () => unknown,
  onSuccess?: (value: unknown) => unknown,
): Effect.Effect<unknown, unknown, unknown> {
  return Effect.suspend(() => {
    let value: unknown;
    try {
      value = thunk();
    } catch (error) {
      return Effect.fail(error);
    }
    return resolve(value, onSuccess);
  });
}
