import * as Schema from "effect/Schema";

/** A URI-reference per RFC 3986: an absolute URI, or a relative reference. */
const uriReference = /^(?:[A-Za-z][A-Za-z0-9+.-]*:[^\s]*|\/\/[^\s]*|[^\s?#][^\s]*)$/;

/** A prefix or namespace segment: a letter, then letters, digits, hyphens or underscores. */
const segment = "[a-z][a-z0-9_-]*";

/** An event segment, which may start with a digit so an event can carry an id such as `42`. */
const eventSegment = "[a-z0-9_-]+";

/** The event `type` on the wire: `<prefix>.<namespace>.<event>`, such as `com.acme.messaging.order_created`. */
const eventType = new RegExp(String.raw`^${segment}(?:\.${segment}){2,}(?:\.${eventSegment})+$`);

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
