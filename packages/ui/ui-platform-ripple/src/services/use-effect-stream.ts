import type { UiWork } from "@efkit/ui-platform";
import type { AsyncResult } from "ripple";
import { Stream } from "effect";
import { RippleUiEnvironment } from "./ripple-environment.js";

/**
 * A stream of the page's environment, for `trackAsync` inside an `@try` block: each element it
 * produces replaces the tracked value, and unmounting stops it. The work returns an Effect
 * `Stream`: on the server, one built from the module's services (`SubscriptionRef.changes`, a
 * `Queue`, a `PubSub`); in the browser, what a `"use server"` function that returns a `Stream`
 * answers, which arrives element by element. The server renders the first element.
 *
 * `trackAsync(useEffectStream(function* () { return yield* visitors(); }))`
 */
export function useEffectStream<A>(
  work: () => UiWork<Stream.Stream<A, unknown, unknown> | AsyncIterable<A>>,
): (previous: A | undefined) => AsyncResult<A> {
  const environment = RippleUiEnvironment.get();
  return () => {
    const abortController = new AbortController();
    const { signal } = abortController;
    // A `Stream` runs with the services of this environment, whichever fiber reads it; what the
    // browser got from a server function is already an async iterable.
    const promise = environment
      .run(work, signal)
      .then((value) =>
        Stream.isStream(value)
          ? environment.run(
              () => Stream.toAsyncIterableEffect(value) as UiWork<AsyncIterable<A>>,
              signal,
            )
          : value,
      );
    return { promise: promise as Promise<AsyncIterable<A>>, abortController };
  };
}
