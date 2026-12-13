import { Schema } from "effect";

export class InvalidGrpcPayload extends Schema.TaggedError<InvalidGrpcPayload>()(
  "InvalidGrpcPayload",
  { cause: Schema.Defect() },
) {}
