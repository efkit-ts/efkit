import type { LifecycleContext } from "@efkit/core/contracts";
import type { EventActor, EventContext } from "@efkit/events";
import type { FeatureSubject } from "../types/feature.js";

type Attribute = string | number | boolean | null | undefined | EventActor;

/** What a decision is not made for: the envelope's version and media types, and the payload. */
const omitted = new Set(["specversion", "datacontenttype", "dataschema", "data"]);

/**
 * The subject of a decision: the running context's event attributes without `data`, then its
 * `actor`. A context without an event, such as the `execute` stage of the application lifecycle,
 * gives its actor alone.
 */
export function subjectOf(context: LifecycleContext | undefined): FeatureSubject {
  const source = context as Partial<EventContext> | undefined;
  const subject: Record<string, Attribute> = {};
  const event = source?.event;
  if (event !== undefined) {
    // A dispatched event reads `type` and `time` through accessors, which a spread leaves out.
    for (const [name, value] of Object.entries({ ...event, type: event.type, time: event.time })) {
      if (
        !omitted.has(name) &&
        (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
      ) {
        subject[name] = value;
      }
    }
  }
  if (source?.actor !== undefined) {
    subject.actor = source.actor;
  }
  return subject;
}
