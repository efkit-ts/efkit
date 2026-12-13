import { Schema } from "effect";

/**
 * A state-field change no command declares: either the entity is not in a
 * state the command leaves, or a notified change moved the field along a pair,
 * or a path, the machine does not have.
 */
export class IllegalTransition extends Schema.TaggedError<IllegalTransition>()(
  "IllegalTransition",
  {
    /** The entity class the machine is for. */
    machine: Schema.String,
    field: Schema.String,
    from: Schema.Unknown,
    to: Schema.Unknown,
    /** The command that was dispatched; absent for a change a handler was notified of. */
    command: Schema.optional(Schema.String),
    /** The states the dispatched command leaves. */
    expected: Schema.optional(Schema.Array(Schema.Unknown)),
  },
) {}
