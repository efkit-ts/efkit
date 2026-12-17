import { ServerAction } from "@efkit/ui-platform";
import { Schema } from "effect";

/** Shared by the browser, which calls it, and the server, whose handler runs it. */
export const FindUser = ServerAction.make("users.find", {
  input: Schema.Struct({ id: Schema.String }),
  output: Schema.Struct({ name: Schema.String, city: Schema.String }),
});
