import { LevelEnvironment } from "@efkit/ui-platform-react/environment";
import { Effect, Fiber, Stream, SubscriptionRef } from "effect";
import { useCallback, useContext, useSyncExternalStore } from "react";

/** Follows a `SubscriptionRef` in a component, subscribing through the page environment. */
export function useSubscriptionRef<A>(ref: SubscriptionRef.SubscriptionRef<A>): A;
export function useSubscriptionRef<A>(
  ref: SubscriptionRef.SubscriptionRef<A> | undefined,
): A | undefined;
export function useSubscriptionRef<A>(
  ref: SubscriptionRef.SubscriptionRef<A> | undefined,
): A | undefined {
  const environment = useContext(LevelEnvironment);
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!ref) {
        return () => {};
      }
      if (environment) {
        const controller = new AbortController();
        void environment
          .run(
            () =>
              Stream.runForEach(SubscriptionRef.changes(ref), () => Effect.sync(() => notify())),
            controller.signal,
          )
          .catch(() => {});
        return () => {
          controller.abort();
        };
      }
      const fiber = Effect.runFork(
        Stream.runForEach(SubscriptionRef.changes(ref), () => Effect.sync(() => notify())),
      );
      return () => {
        Effect.runFork(Fiber.interrupt(fiber));
      };
    },
    [environment, ref],
  );
  const get = useCallback(() => (ref ? SubscriptionRef.getUnsafe(ref) : undefined), [ref]);
  return useSyncExternalStore(subscribe, get, get);
}
