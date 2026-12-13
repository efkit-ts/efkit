import { Schema } from "effect";

/** No handler of this registration declares a task with that name. */
export class UnknownTask extends Schema.TaggedError<UnknownTask>()("UnknownTask", {
  name: Schema.String,
}) {}
