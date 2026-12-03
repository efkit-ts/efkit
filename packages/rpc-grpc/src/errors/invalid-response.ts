import { Schema } from "effect";

export class InvalidGrpcResponse extends Schema.TaggedError<InvalidGrpcResponse>()(
  "InvalidGrpcResponse",
  { cause: Schema.Defect() },
) {}
