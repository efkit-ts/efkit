import { Schema } from "effect";

export class BusinessError extends Schema.TaggedError<BusinessError>()("BusinessError", {
  code: Schema.String,
  details: Schema.optionalKey(Schema.String),
}) {
  override readonly name = "BusinessError";
}
