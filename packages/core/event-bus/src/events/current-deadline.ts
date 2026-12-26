import * as Context from "effect/Context";

/**
 * The deadline a running dispatch inherited or installed, in epoch milliseconds.
 * A child dispatch shortens it and never extends it.
 */
export const CurrentDeadline = Context.Reference<number | undefined>(
  "efkit/events/CurrentDeadline",
  { defaultValue: () => undefined },
);
