import { ServerAction } from "@efkit/ui-platform";
import { Schema } from "effect";

/** Shared by the browser, which calls it, and the server, whose handler runs it. */
export const Bump = ServerAction.make("counter.bump", {
  input: Schema.Struct({ delta: Schema.Number }),
  output: Schema.Number,
});
