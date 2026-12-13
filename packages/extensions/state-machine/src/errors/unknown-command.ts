import { Schema } from "effect";

/** The machine defines no command with that name. */
export class UnknownCommand extends Schema.TaggedError<UnknownCommand>()("UnknownCommand", {
  /** The entity class the machine is for. */
  machine: Schema.String,
  command: Schema.String,
}) {}
