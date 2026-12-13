import { Schema } from "effect";

export class RecordImportRejected extends Schema.TaggedError<RecordImportRejected>()(
  "RecordImportRejected",
  { message: Schema.String },
) {}
