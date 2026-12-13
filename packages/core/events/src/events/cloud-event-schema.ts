import { Schema } from "effect";
import { eventNamespaces } from "./event-namespaces.js";

/** A URI-reference per RFC 3986: an absolute URI, or a relative reference. */
const uriReference = /^(?:[A-Za-z][A-Za-z0-9+.-]*:[^\s]*|\/\/[^\s]*|[^\s?#][^\s]*)$/;

/** One type segment: a letter, then letters, digits, hyphens or underscores. */
const segment = "[a-z][a-z0-9_-]*";

/** The event `type` on the wire: `<prefix>.<namespace>.<event>`, such as `com.acme.messaging.order_created`. */
const eventType = new RegExp(
  `^${segment}(?:\\.${segment})+\\.(?:${eventNamespaces.join("|")})\\.${segment}(?:\\.[a-z0-9_-]+)*$`,
);

/** The RFC 3339 timestamp form CloudEvents requires for `time`. */
const rfc3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Validates the declared attributes of a CloudEvents 1.0 envelope. Extension
 * attributes are validated by the codec, which preserves them.
 */
export function CloudEventSchema() {
  return Schema.Struct({
    specversion: Schema.Literal("1.0"),
    id: Schema.NonEmptyString,
    source: Schema.String.check(
      Schema.isPattern(uriReference, { message: "must be a URI reference" }),
    ),
    type: Schema.String.check(
      Schema.isPattern(eventType, { message: "must be a dotted event type" }),
    ),
    time: Schema.String.check(
      Schema.isPattern(rfc3339, { message: "must be an RFC 3339 timestamp" }),
    ),
    datacontenttype: Schema.optionalKey(Schema.String),
    dataschema: Schema.optionalKey(Schema.String),
    subject: Schema.optionalKey(Schema.String),
    correlationid: Schema.optionalKey(Schema.String),
    causationid: Schema.optionalKey(Schema.String),
  });
}
