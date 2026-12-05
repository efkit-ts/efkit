import { Schema } from "effect";

export class DatabaseOptionError extends Schema.TaggedError<DatabaseOptionError>()(
  "DatabaseOptionError",
  { message: Schema.String },
) {}
