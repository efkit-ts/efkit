import { Schema } from "effect";

/** The in-process queue already holds its capacity of waiting tasks. */
export class TaskQueueFull extends Schema.TaggedError<TaskQueueFull>()("TaskQueueFull", {
  task: Schema.String,
  limit: Schema.Number,
}) {}
