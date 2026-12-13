import { Schema } from "effect";

/**
 * A handler of one transition dispatched another on the same tracked copy.
 * Run the follow-up on a fresh copy, in a notification of its own.
 */
export class ReentrantTransition extends Schema.TaggedError<ReentrantTransition>()(
  "ReentrantTransition",
  {
    /** The entity class the machine is for. */
    machine: Schema.String,
    command: Schema.String,
  },
) {}
