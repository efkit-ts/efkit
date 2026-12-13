import type { ChangeSet, ChangeTrackerService } from "@efkit/change-tracker";
import { Effect } from "effect";

export interface SpyTracker {
  readonly tracker: ChangeTrackerService;
  readonly notified: { readonly changes: readonly Notified[]; readonly context: unknown }[];
  /** Runs inside each notification, as a handler of it would. */
  onNotify?:
    | ((changes: readonly Notified[], context: unknown) => Effect.Effect<void, unknown>)
    | undefined;
}

type Notified = ChangeSet<unknown>;

/** A tracker that records what a dispatch notifies, and lets a test act from inside the notification. */
export function spyTracker(): SpyTracker {
  const spy: SpyTracker = {
    notified: [],
    onNotify: undefined,
    tracker: {
      notifyEffect(changes: readonly Notified[], context: unknown) {
        spy.notified.push({ changes, context });
        return spy.onNotify?.(changes, context) ?? Effect.void;
      },
    } as unknown as ChangeTrackerService,
  };
  return spy;
}
