import type { MetadataReader, ModuleClass } from "@effex/core/contracts";
import type { ErrorMatch } from "../decorators/on-error.js";
import type { ErrorRouteDefinition, EventUse, HandlerClass } from "../types/events.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

/**
 * The error routes of each module: its `errorHandlers`, in the order given. The first handler whose
 * `@OnError` matches the failure handles it; a handler without `@OnError` matches every failure, so
 * putting one last makes it the catch-all. Error handlers are registered nowhere else.
 */
export function errorRoutes(
  uses: readonly EventUse[],
  reader: MetadataReader,
  isModule: (target: HandlerClass) => boolean,
  normal: Map<HandlerClass, ModuleClass>,
) {
  const result = new Map<ModuleClass, Map<HandlerClass, ErrorRouteDefinition>>();
  const owners = new Map<HandlerClass, ModuleClass>();
  for (const { owner, options } of uses) {
    const marked = (options?.handlers ?? []).find((handler) =>
      reader.has(eventMetadata.errorMatch, handler),
    );
    if (marked) {
      throw new TypeError(`${marked.name} declares @OnError: register it in errorHandlers`);
    }
    const entries = options?.errorHandlers ?? [];
    if (!Array.isArray(entries)) {
      throw new TypeError("errorHandlers must be an array of event handler classes");
    }
    if (!entries.length) {
      continue;
    }
    const routes = result.get(owner) ?? new Map<HandlerClass, ErrorRouteDefinition>();
    for (const handler of entries) {
      if (typeof handler !== "function" || isModule(handler) || normal.has(handler)) {
        throw new TypeError(
          "An error handler must be a handler class separate from ordinary events and modules",
        );
      }
      if (owners.has(handler) && owners.get(handler) !== owner) {
        throw new Error(`${handler.name} is registered as an error handler by multiple modules`);
      }
      owners.set(handler, owner);
      const declared = reader.get(eventMetadata.errorMatch, handler) as ErrorMatch | undefined;
      routes.set(handler, { handler, matches: declared?.matches ?? (() => true) });
    }
    result.set(owner, routes);
  }
  return result;
}
