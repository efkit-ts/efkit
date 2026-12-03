import { Schema } from "effect";

export class CacheError extends Schema.TaggedError<CacheError>()("CacheError", {
  operation: Schema.Literals([
    "config",
    "key",
    "acquire",
    "read",
    "encode",
    "decode",
    "write",
    "invalidate",
  ]),
  cause: Schema.optional(Schema.Defect()),
}) {}
