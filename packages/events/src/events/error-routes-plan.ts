import type { MetadataReader, ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { ErrorMatch } from "../decorators/on-error.js";
import type { ErrorRouteDefinition, EventModuleOptions, HandlerClass } from "../types/events.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

function definition(
  handler: HandlerClass,
  fallback: boolean,
  reader: MetadataReader,
): ErrorRouteDefinition {
  const declared = reader.get(eventMetadata.errorMatch, handler) as ErrorMatch | undefined;
  if (declared === undefined && !fallback) {
    throw new TypeError(`${handler.name} must declare @OnError or be the default error handler`);
  }
  // Non-fallback handlers match in registration order; the default handler is
  // the last resort and never preempts an earlier match.
  return {
    handler,
    matches: declared?.matches ?? (() => true),
    fallback: declared?.fallback ?? true,
    order: reader.get(eventMetadata.order, handler) ?? {},
  };
}

function registerRoutes(
  graph: ModuleGraph,
  entries: readonly HandlerClass[],
  owner: ModuleClass,
  routes: Map<HandlerClass, ErrorRouteDefinition>,
  owners: Map<HandlerClass, ModuleClass>,
  normal: Map<HandlerClass, ModuleClass>,
  defaultErrorHandler: HandlerClass | undefined,
): void {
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
    routes.set(handler, definition(handler, defaultErrorHandler === handler, graph.metadata));
  }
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
    registerRoutes(graph, entries, owner, routes, owners, normal, option.defaultErrorHandler);
    if ([...routes.values()].filter((route) => route.fallback).length > 1) {
      throw new Error(`Multiple default error handlers for ${owner.name}`);
    }
    result.set(owner, routes);
  }
  return result;
}
