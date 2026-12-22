import type { Environment } from "@efkit/ui-platform-ripple/environment";
import type { Tracked } from "ripple";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/environment";
import { Effect, Fiber, Stream, SubscriptionRef } from "effect";
import { effect, track } from "ripple";

/** Follows a `SubscriptionRef` in a component, subscribing through the page environment. */
export function useSubscriptionRef<A>(ref: SubscriptionRef.SubscriptionRef<A>): Tracked<A>;
export function useSubscriptionRef<A>(
  ref: SubscriptionRef.SubscriptionRef<A> | undefined,
): Tracked<A | undefined>;
export function useSubscriptionRef<A>(
  ref: SubscriptionRef.SubscriptionRef<A> | undefined,
): Tracked<A | undefined> {
  const value = track<A | undefined>(ref ? SubscriptionRef.getUnsafe(ref) : undefined);
  const environment = RippleUiEnvironment.get() as Environment | undefined;
  effect(() => {
    if (!ref) {
      value.value = undefined;
      return;
    }
    const update = (next: A) => {
      value.value = next;
    };
    if (environment) {
      const abort = new AbortController();
      void environment
        .run(
          () =>
            Stream.runForEach(SubscriptionRef.changes(ref), (next) =>
              Effect.sync(() => update(next)),
            ),
          abort.signal,
        )
        .catch(() => {});
      return () => {
        abort.abort();
      };
    }
    const fiber = Effect.runFork(
      Stream.runForEach(SubscriptionRef.changes(ref), (next) => Effect.sync(() => update(next))),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  });
  return value;
}
