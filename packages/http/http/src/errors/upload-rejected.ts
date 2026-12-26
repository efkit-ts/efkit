import * as Schema from "effect/Schema";

export class UploadRejected extends Schema.TaggedError<UploadRejected>()("UploadRejected", {
  message: Schema.String,
}) {}
