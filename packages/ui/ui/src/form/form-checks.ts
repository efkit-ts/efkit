import { Cause, Context, Effect, Exit, Fiber } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { FormCheckResult } from "./types.js";
import { formSchema } from "./form-schema.js";
import { formValues } from "./form-values.js";

export type FormCheck = (value: unknown, values: unknown) => FormCheckResult;

interface PendingCheck {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

interface FormCheckHost {
  readonly checks: Readonly<Record<string, FormCheck | undefined>>;
  readonly values: () => unknown;
  readonly isRemoved: (pointer: string) => boolean;
  readonly passesSync: (pointer: string) => boolean;
  readonly refresh: (pointer: string) => void;
}

function isIterator(value: unknown): value is Iterator<unknown, unknown, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "next" in value &&
    typeof (value as { next?: unknown }).next === "function" &&
    "return" in value &&
    typeof (value as { return?: unknown }).return === "function" &&
    "throw" in value &&
    typeof (value as { throw?: unknown }).throw === "function" &&
    ((Symbol.iterator in value &&
      typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] === "function") ||
      (Symbol.asyncIterator in value &&
        typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] ===
          "function"))
  );
}

function isIteratorStep(value: unknown): value is IteratorResult<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    (!("done" in value) || typeof (value as { done?: unknown }).done === "boolean")
  );
}

function resolveCheckValue(value: unknown): Effect.Effect<unknown, unknown, unknown> {
  if (Effect.isEffect(value)) {
    return value as Effect.Effect<unknown, unknown, unknown>;
  }
  if (isIterator(value)) {
    return iteratorCheckEffect(value);
  }
  if (formSchema.isPromiseLike(value)) {
    return Effect.promise(() => Promise.resolve(value));
  }
  return Effect.succeed(value);
}

function yieldedCheckValue(value: unknown): Effect.Effect<unknown, unknown, unknown> {
  if (Context.isKey(value)) {
    return Effect.service(value);
  }
  return resolveCheckValue(value);
}

function iteratorCheckEffect(
  iterator: Iterator<unknown, unknown, unknown>,
): Effect.Effect<unknown, unknown, unknown> {
  const step = (
    method: "next" | "return",
    value?: unknown,
  ): Effect.Effect<IteratorResult<unknown>, unknown, unknown> =>
    Effect.suspend(() => {
      try {
        const methodFn = iterator[method];
        if (typeof methodFn !== "function") {
          return Effect.fail("Generator is missing a method");
        }
        const result = methodFn.call(iterator, value);
        if (formSchema.isPromiseLike(result)) {
          return Effect.flatMap(
            Effect.promise(() => Promise.resolve(result)),
            (resolved) =>
              isIteratorStep(resolved)
                ? Effect.succeed(resolved)
                : Effect.fail("Generator methods must produce iterator results"),
          );
        }
        return isIteratorStep(result)
          ? Effect.succeed(result)
          : Effect.fail("Generator methods must produce iterator results");
      } catch (error) {
        return Effect.fail(error);
      }
    });
  const consume = (method: "next" | "return"): Effect.Effect<unknown, unknown, unknown> =>
    Effect.gen(function* () {
      let state = yield* step(method);
      while (!state.done) {
        const next = yield* yieldedCheckValue(state.value);
        state = yield* step("next", next);
      }
      return state.value;
    });
  return Effect.acquireUseRelease(
    Effect.succeed(iterator),
    () => consume("next"),
    () => Effect.asVoid(consume("return")),
  );
}

function normalizeCheckResult(
  value: unknown,
): Effect.Effect<ReadonlyArray<string>, unknown, unknown> {
  return Effect.map(resolveCheckValue(value), (result) => result as ReadonlyArray<string>);
}

/** Owns the async field-check lifecycle: values, generations, cancellation and pending promises. */
export function createFormChecks(host: FormCheckHost) {
  const results = new Map<string, AsyncResult.AsyncResult<ReadonlyArray<string>, never>>();
  const values = new Map<string, unknown>();
  const generations = new Map<string, number>();
  const cancels = new Map<string, () => void>();
  const pendingChecks = new Map<string, PendingCheck>();

  function cancel(pointer: string): void {
    const cancelCurrent = cancels.get(pointer);
    if (cancelCurrent) {
      cancels.delete(pointer);
      cancelCurrent();
    }
    const pending = pendingChecks.get(pointer);
    if (pending) {
      pendingChecks.delete(pointer);
      pending.resolve();
    }
    generations.set(pointer, (generations.get(pointer) ?? 0) + 1);
  }

  function start(pointer: string): void {
    const fn = host.checks[pointer];
    if (!fn) {
      cancel(pointer);
      results.delete(pointer);
      values.delete(pointer);
      return;
    }
    if (host.isRemoved(pointer) || !host.passesSync(pointer)) {
      cancel(pointer);
      results.delete(pointer);
      values.delete(pointer);
      return;
    }
    const value = formValues.getPointer(host.values(), pointer);
    if (
      results.has(pointer) &&
      values.has(pointer) &&
      formValues.equal(values.get(pointer), value)
    ) {
      return;
    }
    cancel(pointer);
    const generation = (generations.get(pointer) ?? 0) + 1;
    generations.set(pointer, generation);
    values.set(pointer, formValues.clone(value));
    results.set(pointer, AsyncResult.initial(true));
    let cancelled = false;
    let resolvePending: () => void = () => {};
    const promise = new Promise<void>((resolve) => {
      resolvePending = resolve;
    });
    pendingChecks.set(pointer, { promise, resolve: resolvePending });
    const commit = (errors: ReadonlyArray<string>): void => {
      if (cancelled || generations.get(pointer) !== generation) {
        return;
      }
      results.set(pointer, AsyncResult.success(errors));
      const pending = pendingChecks.get(pointer);
      if (pending) {
        pendingChecks.delete(pointer);
        pending.resolve();
      }
      cancels.delete(pointer);
      host.refresh(pointer);
    };
    let effect: Effect.Effect<ReadonlyArray<string>, unknown, unknown>;
    try {
      effect = normalizeCheckResult(fn(value, host.values()));
    } catch (error) {
      effect = Effect.fail(error);
    }
    const fiber = Effect.runFork(
      Effect.map(
        Effect.exit(effect as Effect.Effect<ReadonlyArray<string>, unknown, never>),
        (exit) => {
          if (Exit.isSuccess(exit)) {
            commit(exit.value);
          } else {
            commit([formSchema.messageOf(Cause.squash(exit.cause))]);
          }
        },
      ),
    );
    cancels.set(pointer, () => {
      cancelled = true;
      Effect.runFork(Fiber.interrupt(fiber));
    });
  }

  function syncChanged(changedPointer: string): void {
    for (const checkPointer of Object.keys(host.checks)) {
      if (formValues.overlaps(checkPointer, changedPointer)) {
        start(checkPointer);
      }
    }
  }

  function cancelUnder(prefix: string): void {
    const pointers = new Set(results.keys());
    for (const pointer of cancels.keys()) {
      pointers.add(pointer);
    }
    for (const checkPointer of pointers) {
      if (formValues.overlaps(checkPointer, prefix)) {
        cancel(checkPointer);
        results.delete(checkPointer);
        values.delete(checkPointer);
      }
    }
  }

  function reset(): void {
    const pointers = new Set(cancels.keys());
    for (const pointer of pendingChecks.keys()) {
      pointers.add(pointer);
    }
    for (const pointer of pointers) {
      cancel(pointer);
    }
    results.clear();
    values.clear();
  }

  function moveRows(mapPointer: (pointer: string) => string, aPath: string, bPath: string): void {
    const movedResults = new Map<string, AsyncResult.AsyncResult<ReadonlyArray<string>, never>>();
    const movedValues = new Map<string, unknown>();
    const swappedChecks = new Set(results.keys());
    for (const pointer of cancels.keys()) {
      swappedChecks.add(pointer);
    }
    for (const checkPointer of swappedChecks) {
      if (formValues.isUnder(checkPointer, aPath) || formValues.isUnder(checkPointer, bPath)) {
        cancel(checkPointer);
        const result = results.get(checkPointer);
        const value = values.get(checkPointer);
        if (result && result._tag === "Success" && !result.waiting) {
          movedResults.set(mapPointer(checkPointer), result);
          if (value !== undefined) {
            movedValues.set(mapPointer(checkPointer), value);
          }
        }
        results.delete(checkPointer);
        values.delete(checkPointer);
      }
    }
    for (const [pointer, result] of movedResults) {
      results.set(pointer, result);
    }
    for (const [pointer, value] of movedValues) {
      values.set(pointer, value);
    }
  }

  function pending(): Promise<void>[] {
    return [...pendingChecks.values()].map((entry) => entry.promise);
  }

  return {
    has: (pointer: string): boolean => results.has(pointer),
    result: (pointer: string) =>
      results.get(pointer) as AsyncResult.AsyncResult<ReadonlyArray<string>, never> | undefined,
    start,
    cancel,
    syncChanged,
    cancelUnder,
    reset,
    moveRows,
    pending,
  };
}
