import * as Context from "effect/Context";

/** The flag a server action sets for its call: the browser is to show the page again with the answer. */
export const refreshScope = Context.Reference<{ requested: boolean } | undefined>(
  "efkit/ui/refreshScope",
  { defaultValue: () => undefined },
);
