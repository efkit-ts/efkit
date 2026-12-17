import type { Environment, Work } from "@efkit/ui-platform";
import { Stream } from "effect";

/** What a call answers: an Effect `Stream` becomes an `AsyncIterable` of its elements, anything else stays. */
export type Answered<Result> =
  Result extends Stream.Stream<infer Element, unknown, unknown> ? AsyncIterable<Element> : Result;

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
  return Stream.isStream(result)
    ? environment.run(() => Stream.toAsyncIterableEffect(result) as Work<unknown>, signal)
    : result;
}
