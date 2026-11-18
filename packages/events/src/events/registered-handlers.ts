import type { ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { HandlerClass } from "../types/events.js";

function isHandlerClass(value: unknown): value is HandlerClass {
  return typeof value === "function";
}

function handlersFromOption(option: unknown): readonly unknown[] {
  if (option === undefined) {
    return [];
  }
  if (typeof option !== "object" || option === null) {
    throw new TypeError("EventModule options must be an object");
  }
  if (!("handlers" in option) || option.handlers === undefined) {
    return [];
  }
  if (!Array.isArray(option.handlers)) {
    throw new TypeError("Event handlers must be an array");
  }
  return option.handlers;
}

function registerHandler(
  handler: unknown,
  owner: ModuleClass,
  handlers: Map<HandlerClass, ModuleClass>,
  modules: Set<ModuleClass>,
) {
  if (!isHandlerClass(handler)) {
    throw new TypeError("Event handlers must be classes");
  }
  const previous = handlers.get(handler);
  if (previous && previous !== owner) {
    throw new Error(`${handler.name} is registered by multiple modules`);
  }
  if (modules.has(handler)) {
    throw new Error(`${handler.name} cannot be both a module and an event handler`);
  }
  handlers.set(handler, owner);
}

export function registeredHandlers(
  options: readonly unknown[],
  graph: ModuleGraph,
  eventModule: ModuleClass,
): Map<HandlerClass, ModuleClass> {
  const owners = graph.uses.filter((use) => use.module === eventModule).map((use) => use.owner);
  if (options.length < owners.length) {
    throw new Error("Missing EventModule configuration");
  }
  const handlers = new Map<HandlerClass, ModuleClass>();
  const modules = new Set(graph.modules);
  for (const [index, option] of options.entries()) {
    const owner = owners[index] ?? (graph.modules.at(-1) === eventModule ? eventModule : undefined);
    if (!owner) {
      throw new Error("Missing module owner for EventModule configuration");
    }
    for (const handler of handlersFromOption(option)) {
      registerHandler(handler, owner, handlers, modules);
    }
  }
  return handlers;
}
