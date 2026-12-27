import type { Stream } from "effect";
import type { Environment, Work } from "../types/ui.js";

/** What a call answers: an Effect `Stream` becomes an `AsyncIterable` of its elements, anything else stays. */
export type Answered<Result> =
  Result extends Stream.Stream<infer Element, unknown, unknown> ? AsyncIterable<Element> : Result;

const streamTypeId = "~effect/Stream";

function isStream(value: unknown): value is Stream.Stream<unknown, unknown, unknown> {
  return typeof value === "object" && value !== null && streamTypeId in value;
}

/**
 * Ends reading `iterable` when `signal` aborts: a reader waiting for the next element is answered
 * that the stream is over, and the stream's work stops with the call.
 */
function untilAborted<A>(iterable: AsyncIterable<A>, signal: AbortSignal): AsyncIterable<A> {
  return {
    [Symbol.asyncIterator]() {
      const iterator = iterable[Symbol.asyncIterator]();
      const over: IteratorResult<A> = { done: true, value: undefined as never };
      let closing: Promise<IteratorResult<A>> | undefined;
      const onAbort = () => {
        closing ??= Promise.resolve(iterator.return?.()).then(
          () => over,
          () => over,
        );
      };
      const ended = new Promise<IteratorResult<A>>((resolve) => {
        signal.addEventListener("abort", onAbort, { once: true });
        signal.addEventListener("abort", () => resolve(over), { once: true });
        if (signal.aborted) {
          onAbort();
          resolve(over);
        }
      });
      return {
        next: () =>
          Promise.race([iterator.next(), ended]).then((next) => {
            if (next.done) {
              signal.removeEventListener("abort", onAbort);
            }
            return next;
          }),
        return: () => {
          onAbort();
          return closing!;
        },
      };
    },
  };
}

/**
 * Runs one call in the environment of the page. A call that answers an Effect `Stream` is
 * answered as an `AsyncIterable` that reads the stream with the services of that environment,
 * whichever fiber reads it, and stops it when the reader stops or `signal` aborts.
 */
export async function runAnswered(
  environment: Environment,
  work: () => Work<unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const result = await environment.run(work, signal);
  if (!isStream(result)) {
    return result;
  }
  const { toAsyncIterableEffect } = await import("effect/Stream");
  const iterable = (await environment.run(
    () => toAsyncIterableEffect(result) as Work<unknown>,
    signal,
  )) as AsyncIterable<unknown>;
  return signal ? untilAborted(iterable, signal) : iterable;
}
