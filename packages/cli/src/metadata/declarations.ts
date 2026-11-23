import { createToken } from "@effex/core/extension";
import type { HandlerClass } from "@effex/events";
import type { CommandFlags } from "../types/binding.js";

export const declarations = Object.freeze({
  doc: createToken<string>("cli/doc"),
  payload: createToken<CommandFlags>("cli/payload"),
  invocation: createToken<HandlerClass>("cli/invocation"),
});
