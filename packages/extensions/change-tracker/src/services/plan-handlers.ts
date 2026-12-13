import type { Class } from "@efkit/core";
import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type { ChangeEvent } from "../types/events.js";
import type { ChangeSet } from "./change-set.js";
import { changeMetadata } from "../metadata/declarations.js";

/** One change event as a notification matches it: by its entity class, then by its predicate. */
export interface PlannedEvent {
  readonly id: symbol;
  readonly token: ChangeEvent<unknown>;
  readonly entity: Class<unknown>;
  readonly matches: (change: ChangeSet<unknown>) => boolean;
}

/** A registered handler and, in declaration order, the change events it waits for. */
export interface HandlerPlan {
  /** `event`: `handle` runs for each matched event. `composite`: once, when every event matched. */
  readonly kind: "event" | "composite";
  readonly handler: HandlerClass;
  readonly owner: ModuleClass;
  readonly events: readonly PlannedEvent[];
}

/** Reads what each handler declared, in the order its module registered it. */
export function planHandlers(
  owner: ModuleClass,
  handlers: readonly HandlerClass[],
  metadata: MetadataReader,
): readonly HandlerPlan[] {
  const planned = new Map<symbol, PlannedEvent>();
  const plan = (token: ChangeEvent<unknown>): PlannedEvent => {
    let event = planned.get(token.id);
    if (event === undefined) {
      event = {
        id: token.id,
        token,
        entity: token.entity,
        matches: (change) => token.predicate(change),
      };
      planned.set(token.id, event);
    }
    return event;
  };
  return handlers.map((handler) => {
    const events = metadata.get(changeMetadata.events, handler);
    const allOf = metadata.get(changeMetadata.allOf, handler);
    if (events === undefined && allOf === undefined) {
      throw new Error(
        `${handler.name} is registered with @UseChangeTracker without @OnChange or @OnAllOf`,
      );
    }
    return {
      kind: allOf === undefined ? "event" : "composite",
      handler,
      owner,
      // The registry lists stacked decorators top-down: the order the handler declared them.
      events: (allOf ?? events ?? []).map(plan),
    };
  });
}
