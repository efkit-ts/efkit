import type { Environment } from "@efkit/ui-platform-ripple/environment";
import { invoke } from "@efkit/core/runtime";
import { Effect } from "effect";

/** Runs an event handler in the page environment and reports uncanceled failures. */
export function runEventHandler(
  environment: Environment | undefined,
  work: () => unknown,
  signal: AbortSignal,
): void {
  const result = environment
    ? environment.run(work, signal)
    : Effect.runPromise(invoke(work), { signal });
  void result.catch((error: unknown) => {
    if (!signal.aborted) {
      console.error("UI event handler failed", error);
    }
  });
}
