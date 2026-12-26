import * as Schema from "effect/Schema";

export class RecordImportRejected extends Schema.TaggedError<RecordImportRejected>()(
  "RecordImportRejected",
  { message: Schema.String },
) {}
