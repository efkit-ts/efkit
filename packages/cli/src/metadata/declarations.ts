import { createToken } from "@effex/core/extension";
import type { HandlerClass } from "@effex/events";
import type { CommandFlags } from "../types/binding.js";
import type { CommandModel } from "../types/command.js";

export const declarations = Object.freeze({
  command: createToken<{ readonly model: CommandModel; readonly event: symbol }>("cli/command"),
  payload: createToken<CommandFlags>("cli/payload"),
  invocation: createToken<HandlerClass>("cli/invocation"),
});
