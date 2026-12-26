import * as Schema from "effect/Schema";

/** An application failure that can be presented as an HTTP 422. */
export class DomainError extends Schema.TaggedError<DomainError>()("DomainError", {
  code: Schema.String,
  details: Schema.optionalKey(Schema.String),
}) {}
