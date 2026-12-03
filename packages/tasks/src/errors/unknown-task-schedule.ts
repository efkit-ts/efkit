import { Schema } from "effect";

/** This registration has no schedule with that id. */
export class UnknownTaskSchedule extends Schema.TaggedError<UnknownTaskSchedule>()(
  "UnknownTaskSchedule",
  {
    id: Schema.String,
  },
) {}
