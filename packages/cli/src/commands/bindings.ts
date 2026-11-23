import type { ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import { documentation } from "@effex/core";
import { EventModule, eventName } from "@effex/events";
import type { CommandBinding } from "../types/binding.js";
import type { UseCliOptions } from "../types/command.js";
import { declarations } from "../metadata/declarations.js";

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
      const declared = EventModule.getEvent(handler, graph.metadata);
      const identity = declared === undefined ? undefined : eventName(declared);
      const name =
        identity !== undefined && identity.startsWith("cmd:") ? identity.slice(4) : undefined;
      if (declared === undefined || name === undefined || owners.get(handler) !== use.owner) {
        throw new Error(`${handler.name} must be a registered CLI handler with @Command`);
      }
      if (bindings.has(name)) {
        throw new Error(`Multiple CLI handlers for ${name}`);
      }
      const flags = graph.metadata.get(declarations.payload, handler) ?? {};
      const doc = graph.metadata.get(documentation.operation, handler)?.summary;
      bindings.set(name, {
        model: { command: name, ...(doc !== undefined && { doc }) },
        event: declared as symbol,
        owner: use.owner,
        flags,
      });
    }
  }
  return [...bindings.values()];
}
