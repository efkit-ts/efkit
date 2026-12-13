import type { Tracked } from "../types/change.js";
import type { ChangeEvent } from "../types/events.js";
import type { HandlerPlan, PlannedEvent } from "./plan-handlers.js";
import { ChangeSet } from "./change-set.js";
import { Change } from "./change.js";
import { EventChangeSets } from "./event-change-sets.js";

/** What one handler run of a batch receives. */
export type Notified = Tracked<object> | ChangeSet<unknown>;

export interface Delivery {
  readonly plan: HandlerPlan;
  /** The change set of a matched event, or the matched change sets of a composite handler. */
  readonly input: ChangeSet<unknown> | EventChangeSets;
  /** The event that matched; absent for a composite handler, whose events `input` lists. */
  readonly matched?: ChangeEvent<unknown>;
}

/**
 * Matches each change against every event, in the order the caller listed
 * them, and lays out one delivery per handler run. A tracked copy contributes
 * its change set when it has anything to notify; a change set given as it is
 * contributes itself. An event matches at most once per batch: the first
 * change its predicate accepts supplies its change set.
 */
export function planBatch(
  events: readonly PlannedEvent[],
  handlers: readonly HandlerPlan[],
  notified: readonly Notified[],
): readonly Delivery[] {
  const matched = new Map<symbol, ChangeSet<unknown>>();
  for (const item of notified) {
    let set: ChangeSet<unknown>;
    if (item instanceof ChangeSet) {
      set = item;
    } else {
      const change: unknown = item.$change;
      if (!(change instanceof Change)) {
        throw new TypeError("notify() takes the objects track() returned, or change sets");
      }
      if (!change.isDirty) {
        continue;
      }
      set = change.changeSet();
    }
    const entity = set.after ?? set.before;
    for (const event of events) {
      if (!matched.has(event.id) && entity instanceof event.entity && event.matches(set)) {
        matched.set(event.id, set);
      }
    }
  }
  const deliveries: Delivery[] = [];
  for (const plan of handlers) {
    if (plan.kind === "composite") {
      if (plan.events.every((event) => matched.has(event.id))) {
        const sets = plan.events.map(
          (event) => [event.token, matched.get(event.id) as ChangeSet<unknown>] as const,
        );
        deliveries.push({ plan, input: new EventChangeSets(sets) });
      }
    } else {
      for (const event of plan.events) {
        const set = matched.get(event.id);
        if (set !== undefined) {
          deliveries.push({ plan, input: set, matched: event.token });
        }
      }
    }
  }
  return deliveries;
}
