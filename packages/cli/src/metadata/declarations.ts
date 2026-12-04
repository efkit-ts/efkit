import type { HandlerClass } from "@efkit/events";
import { createToken } from "@efkit/core/extension";
import type { CommandFlags } from "../types/binding.js";

export const declarations = Object.freeze({
  doc: createToken<string>("cli/doc"),
  payload: createToken<CommandFlags>("cli/payload"),
  invocation: createToken<HandlerClass>("cli/invocation"),
});
