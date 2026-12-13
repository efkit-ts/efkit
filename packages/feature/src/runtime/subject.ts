import type { LifecycleContext } from "@efkit/core/contracts";
import type { EventContext } from "@efkit/events";
import type { FeatureSubject } from "../types/feature.js";

/**
 * The subject of a decision: the CloudEvents attributes of the running context's event, without
 * `data`, and its actor. A context without an event, such as the `execute` stage of the
 * application lifecycle, gives its actor alone.
 */
export function featureSubject(context: LifecycleContext | undefined): FeatureSubject {
  const source = context as Partial<EventContext> | undefined;
  const subject: Record<string, unknown> = {};
  const event = source?.event;
  if (event !== undefined) {
    // A dispatched event reads `type` and `time` through accessors, which a spread leaves out.
    for (const [name, value] of Object.entries({ ...event, type: event.type, time: event.time })) {
      if (name !== "data") {
        subject[name] = value;
      }
    }
  }
  if (source?.actor !== undefined) {
    subject.actor = source.actor;
  }
  return subject;
}
