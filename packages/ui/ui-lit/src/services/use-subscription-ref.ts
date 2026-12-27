import { LitUiEnvironment } from "@efkit/ui-platform-lit/environment";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { Effect, Fiber, Stream, SubscriptionRef } from "effect";

/** Follows a `SubscriptionRef` in a component, subscribing through the page environment. */
export function useSubscriptionRef<A>(ref: SubscriptionRef.SubscriptionRef<A>): A;
export function useSubscriptionRef<A>(
  ref: SubscriptionRef.SubscriptionRef<A> | undefined,
): A | undefined;
export function useSubscriptionRef<A>(
  ref: SubscriptionRef.SubscriptionRef<A> | undefined,
): A | undefined {
  const [, force] = hookRuntime.useState(0);
  const environment = LitUiEnvironment.get();
  hookRuntime.useEffect(() => {
    if (!ref) {
      return;
    }
    const notify = () => force((value) => value + 1);
    if (environment) {
      const controller = new AbortController();
      void environment
        .run(
          () => Stream.runForEach(SubscriptionRef.changes(ref), () => Effect.sync(notify)),
          controller.signal,
        )
        .catch(() => {});
      return () => {
        controller.abort();
      };
    }
    const fiber = Effect.runFork(
      Stream.runForEach(SubscriptionRef.changes(ref), () => Effect.sync(notify)),
    );
    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [environment, ref]);
  return ref ? SubscriptionRef.getUnsafe(ref) : undefined;
}
