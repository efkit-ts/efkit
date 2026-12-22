import type { Environment } from "@efkit/ui-platform-ripple/environment";
import { invoke } from "@efkit/core/runtime";
import { Effect } from "effect";

/** Runs one ws handler in the page environment, or in the core runtime outside a page. */
export function runWsHandler(
  environment: Environment | undefined,
  work: () => unknown,
  signal: AbortSignal,
): void {
  if (environment) {
    void environment.run(work, signal).catch(() => undefined);
    return;
  }
  void Effect.runPromise(invoke(work), { signal }).catch(() => undefined);
}
