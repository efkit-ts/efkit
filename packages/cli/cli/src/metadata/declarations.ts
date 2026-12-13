import type { HandlerClass } from "@efkit/events";
import { createToken } from "@efkit/core/extension";

export const declarations = Object.freeze({
  invocation: createToken<HandlerClass>("cli/invocation"),
});
