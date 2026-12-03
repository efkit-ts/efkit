import { Schema } from "effect";

export class UploadRejected extends Schema.TaggedError<UploadRejected>()("UploadRejected", {
  message: Schema.String,
}) {}
