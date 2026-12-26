import * as Schema from "effect/Schema";

/** A dispatch or handler budget expired: its work was interrupted after its scoped cleanup ran. */
export class EventTimeoutError extends Schema.TaggedError<EventTimeoutError>()(
  "EventTimeoutError",
  { event: Schema.String, timeout: Schema.Number },
) {}
