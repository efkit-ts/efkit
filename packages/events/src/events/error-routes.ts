import { eventMetadata } from "../metadata/metadata-keys.js";
import { matchesEvent } from "./matches-event.js";
import { matchPattern, parseEventPattern, isPattern } from "./event-pattern.js";
import type { MetadataReader, ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { ErrorRouteDefinition, EventModuleOptions, HandlerClass } from "../types/events.js";

function definition(
  handler: HandlerClass,
  fallback: boolean,
  reader: MetadataReader,
): ErrorRouteDefinition {
  const matcher = reader.get(eventMetadata.matcher, handler);
  const key = reader.get(eventMetadata.event, handler);
  const kind = reader.get(eventMetadata.errorMatch, handler);
  if (!matcher && !key && !fallback) {
    throw new TypeError(`${handler.name} must declare an @On or @OnError error matcher`);
  }
  if (matcher?.kind === "pattern") {
    const pattern = matcher.pattern;
    return {
      handler,
      matches: (input) =>
        typeof input === "string" && matchPattern(pattern, input) !== undefined,
      priority: fallback ? 3 : kind === "error" ? 2 : kind === "category" ? 1 : 0,
      order: reader.get(eventMetadata.order, handler) ?? {},
    };
  }
  const matches = matcher
    ? matchesEvent(matcher)
    : typeof key === "function"
      ? (input: unknown) => input instanceof key
      : key !== undefined
        ? (input: unknown) => input === key
        : () => true;
  return {
    handler,
    matches,
    priority: fallback ? 3 : kind === "error" ? 2 : kind === "category" ? 1 : 0,
    order: reader.get(eventMetadata.order, handler) ?? {},
  };
}

/** Derive the routing name for a reported failure; callers may add detail (e.g. http.400). */
/**
 * Derive the `error:` namespace identity for a reported failure. Named error
 * subclasses route to `error:<name>` even when they inherit the default
 * `"Error"` name; plain Errors and non-Errors fall back to the `error` root.
 */
export function errorEventName(error: unknown): string {
  if (error instanceof Error) {
    const name = error.name !== "Error" ? error.name : (error.constructor as { name?: string }).name;
    if (typeof name === "string" && name !== "Error") {
      return `error:${name}`;
    }
  }
  return "error";
}

export function errorRoutes(
  options: readonly EventModuleOptions[],
  graph: ModuleGraph,
  eventModule: ModuleClass,
  normal: Map<HandlerClass, ModuleClass>,
) {
  const uses = graph.uses.filter((use) => use.module === eventModule);
  const result = new Map<ModuleClass, Map<HandlerClass, ErrorRouteDefinition>>();
  const owners = new Map<HandlerClass, ModuleClass>();
  for (const handler of normal.keys()) {
    if (graph.metadata.has(eventMetadata.errorMatch, handler)) {
      normal.delete(handler);
    }
  }
  for (const [index, option] of options.entries()) {
    const owner = uses[index]?.owner ?? eventModule;
    const marked = (option.handlers ?? []).filter((handler) =>
      graph.metadata.has(eventMetadata.errorMatch, handler),
    );
    if (option.errorHandlers !== undefined && !Array.isArray(option.errorHandlers)) {
      throw new TypeError("errorHandlers must be an array of event handler classes");
    }
    const entries = [
      ...marked,
      ...(option.errorHandlers ?? []),
      ...(option.defaultErrorHandler !== undefined ? [option.defaultErrorHandler] : []),
    ];
    if (!entries.length) {
      continue;
    }
    const routes = result.get(owner) ?? new Map<HandlerClass, ErrorRouteDefinition>();
    for (const handler of entries) {
      if (typeof handler !== "function" || graph.modules.includes(handler) || normal.has(handler)) {
        throw new TypeError(
          "An error handler must be a handler class separate from ordinary events and modules",
        );
      }
      if (owners.has(handler) && owners.get(handler) !== owner) {
        throw new Error(`${handler.name} is registered as an error handler by multiple modules`);
      }
      owners.set(handler, owner);
      const route = definition(handler, option.defaultErrorHandler === handler, graph.metadata);
      if (routes.has(handler) && routes.get(handler)?.priority !== route.priority) {
        throw new Error(`Conflicting error handler registrations: ${handler.name}`);
      }
      routes.set(handler, route);
    }
    if ([...routes.values()].filter((route) => route.priority === 3).length > 1) {
      throw new Error(`Multiple default error handlers for ${owner.name}`);
    }
    result.set(owner, routes);
  }
  return result;
}
