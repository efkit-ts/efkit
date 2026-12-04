import { On } from "@efkit/events";
import type { CommandModel } from "../types/command.js";
import { isCommandLabel } from "../commands/command-label.js";

/** Declare the `cmd:<name>` event; the CLI adapter derives the command name from it. */
export function Command(
  model: CommandModel,
): (target: Parameters<ReturnType<typeof On>>[0]) => void {
  if (!isCommandLabel(model.command)) {
    throw new TypeError("Invalid CLI command declaration");
  }
  return On(`cmd:${model.command}`);
}
