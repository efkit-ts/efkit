import { EventModule } from "@effex/events";
import { declarations } from "../metadata/declarations.js";
import type { ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import type { CommandBinding } from "../types/binding.js";
import type { UseCliOptions } from "../types/command.js";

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
      const command = graph.metadata.get(declarations.command, handler);
      if (!command || owners.get(handler) !== use.owner) {
        throw new Error(`${handler.name} must be a registered CLI handler with @On`);
      }
      if (bindings.has(command.model.command)) {
        throw new Error(`Multiple CLI handlers for ${command.model.command}`);
      }
      const flags = graph.metadata.get(declarations.payload, handler) ?? {};
      bindings.set(command.model.command, { ...command, owner: use.owner, flags });
    }
  }
  return [...bindings.values()];
}
