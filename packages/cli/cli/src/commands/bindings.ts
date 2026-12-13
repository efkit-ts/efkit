import type { ModuleClass, ModuleGraph } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { documentation } from "@efkit/core";
import { EventModule, eventName } from "@efkit/events";
import type { CommandBinding } from "../types/binding.js";
import type { CommandFields } from "../types/command.js";
import type { UseCliOptions } from "../types/command.js";
import { commandFlags } from "./flags.js";

function commandBinding(
  graph: ModuleGraph,
  handler: HandlerClass,
  owner: ModuleClass,
  owners: ReadonlyMap<HandlerClass, ModuleClass>,
): CommandBinding {
  const declared = EventModule.getEvent(handler, graph.metadata);
  const identity = declared === undefined ? undefined : eventName(declared);
  const name = identity?.startsWith("cmd:") ? identity.slice(4) : undefined;
  if (declared === undefined || name === undefined || owners.get(handler) !== owner) {
    throw new Error(`${handler.name} must be a registered CLI handler with @Command`);
  }
  // The flags follow from the payload `@efkit/schema/cli` declared.
  const fields = graph.metadata.get(documentation.payload, handler);
  const flags = fields === undefined ? {} : commandFlags(fields as CommandFields).flags;
  const operation = graph.metadata.get(documentation.operation, handler);
  const description = operation?.description;
  const doc = typeof description === "string" ? description : operation?.summary;
  return {
    model: { command: name, ...(doc !== undefined && { doc }) },
    event: declared as symbol,
    owner,
    flags,
  };
}

export function commandBindings(
  graph: ModuleGraph,
  cliModule: ModuleClass,
): readonly CommandBinding[] {
  const bindings = new Map<string, CommandBinding>();
  const owners = EventModule.getHandlerOwners(graph);
  for (const use of graph.uses) {
    if (use.module !== cliModule) {
      continue;
    }
    const options = use.options as UseCliOptions | undefined;
    if (!Array.isArray(options?.handlers)) {
      throw new TypeError("CLI handlers must be an array");
    }
    for (const handler of options.handlers as readonly HandlerClass[]) {
      const binding = commandBinding(graph, handler, use.owner, owners);
      const name = binding.model.command;
      if (bindings.has(name)) {
        throw new Error(`Multiple CLI handlers for ${name}`);
      }
      bindings.set(name, binding);
    }
  }
  return [...bindings.values()];
}
