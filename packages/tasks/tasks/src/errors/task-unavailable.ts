import { Schema } from "effect";

/** The adapter accepts no work: the process runs commands only, or the adapter stopped or failed. */
export class TaskUnavailable extends Schema.TaggedError<TaskUnavailable>()("TaskUnavailable", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
