import { Schema } from "effect";

/** A schedule could not be built from its id, date, cron expression or timezone. */
export class InvalidTaskSchedule extends Schema.TaggedError<InvalidTaskSchedule>()(
  "InvalidTaskSchedule",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}
