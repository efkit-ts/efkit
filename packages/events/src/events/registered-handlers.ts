import type { ModuleClass } from "@effex/core/contracts";
import type { EventUse, HandlerClass } from "../types/events.js";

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
  isModule: (target: HandlerClass) => boolean,
) {
  if (!isHandlerClass(handler)) {
    throw new TypeError("Event handlers must be classes");
  }
  const previous = handlers.get(handler);
  if (previous && previous !== owner) {
    throw new Error(`${handler.name} is registered by multiple modules`);
  }
  if (isModule(handler)) {
    throw new Error(`${handler.name} cannot be both a module and an event handler`);
  }
  handlers.set(handler, owner);
}

export function registeredHandlers(
  uses: readonly EventUse[],
  isModule: (target: HandlerClass) => boolean,
): Map<HandlerClass, ModuleClass> {
  const handlers = new Map<HandlerClass, ModuleClass>();
  for (const { owner, options } of uses) {
    for (const handler of handlersFromOption(options)) {
      registerHandler(handler, owner, handlers, isModule);
    }
  }
  return handlers;
}
