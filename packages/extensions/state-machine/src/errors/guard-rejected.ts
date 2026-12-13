import { Schema } from "effect";

/** The command's guard refused the transition. Nothing was written. */
export class GuardRejected extends Schema.TaggedError<GuardRejected>()("GuardRejected", {
  /** The entity class the machine is for. */
  machine: Schema.String,
  command: Schema.String,
  from: Schema.Unknown,
  to: Schema.Unknown,
}) {}
