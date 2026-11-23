import { On } from "@effex/events";
import { isCommandName } from "../commands/name.js";
import type { CommandModel } from "../types/command.js";

/** Declare the `cmd:<name>` event; the CLI adapter derives the command name from it. */
export function Command(
  model: CommandModel,
): (target: Parameters<ReturnType<typeof On>>[0]) => void {
  if (!isCommandName(model.command)) {
    throw new TypeError("Invalid CLI command declaration");
  }
  return On(`cmd:${model.command}`);
}
