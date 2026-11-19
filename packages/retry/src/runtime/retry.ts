import { Effect, Schedule } from "effect";
import { validateOptions } from "../lib/validate-options.js";
import type { RetryOptions } from "../types/retry.js";

type AsyncResult<A, E, R> = Promise<A> | Effect.Effect<A, E, R>;

function run<A, E, R>(
  options: RetryOptions,
  first: Effect.Effect<A, E, R>,
  again: () => Effect.Effect<A, E, R>,
) {
  if (options.attempts === 1) {
    return first;
  }
  const schedule = Schedule.recurs(options.attempts - 1).pipe(
    Schedule.setInputType<E>(),
    Schedule.while(({ input }) => Effect.sync(() => options.failPolicy?.(input) ?? true)),
    Schedule.modifyDelay(({ attempt }) =>
      Effect.sync(() => {
        const ms = options.backoff?.(attempt) ?? 0;
        if (!Number.isFinite(ms) || ms < 0) {
          throw new RangeError("Retry backoff must return finite, nonnegative milliseconds");
        }
        return ms;
      }),
    ),
  );
  return Effect.suspend(() => {
    let initial = true;
    return Effect.retry(
      Effect.suspend(() => {
        if (!initial) {
          return again();
        }
        initial = false;
        return first;
      }),
      schedule,
    );
  });
}

function fromPromise<A>(work: () => Promise<A>) {
  // @effect-diagnostics-next-line unknownInEffectCatch:off
  return Effect.tryPromise({ try: work, catch: (reason) => reason });
}

export function retry<A, E, R>(
  options: RetryOptions,
  work: () => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R>;
export function retry<A>(options: RetryOptions, work: () => Promise<A>): Promise<A>;
export function retry<A, E, R>(
  options: RetryOptions,
  work: () => AsyncResult<A, E, R>,
): AsyncResult<A, E, R>;
export function retry<A, E, R>(
  options: RetryOptions,
  work: () => AsyncResult<A, E, R>,
): AsyncResult<A, E, R> {
  const policy = validateOptions(options);
  const first = work();
  if (Effect.isEffect(first)) {
    return run(policy, first, () => {
      const next = work();
      if (!Effect.isEffect(next)) {
        throw new TypeError("Retry operation changed from Effect to Promise");
      }
      return next;
    });
  }
  return Effect.runPromise(
    run(
      policy,
      fromPromise(() => first),
      () =>
        fromPromise(() => {
          const next = work();
          if (Effect.isEffect(next)) {
            throw new TypeError("Retry operation changed from Promise to Effect");
          }
          return next;
        }),
    ),
  );
}
