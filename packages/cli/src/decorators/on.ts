import { metadata } from "@effex/core/extension";
import { declareTransportEvent } from "@effex/events";
import { isCommandName } from "../commands/name.js";
import { declarations } from "../metadata/declarations.js";
import type { HandlerClass } from "@effex/events";
import type { CommandModel } from "../types/command.js";

export function Command(model: CommandModel): (handler: HandlerClass) => void {
  if (!isCommandName(model.command) || (model.doc !== undefined && typeof model.doc !== "string")) {
    throw new TypeError("Invalid CLI command declaration");
  }
  const event = Symbol(`cmd:${model.command}`);
  const declare = declareTransportEvent(event);
  const binding = { model: Object.freeze({ ...model }), event };
  return (target) => {
    declare(target);
    metadata.set(declarations.command, target, binding);
  };
}
