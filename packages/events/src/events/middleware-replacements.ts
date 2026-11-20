import { eventMetadata } from "../metadata/metadata-keys.js";
import type { ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { HandlerClass, MiddlewareRegistration } from "../types/events.js";

type Declaration = { readonly registration: MiddlewareRegistration; readonly owner: ModuleClass };
type Groups = [MiddlewareRegistration[], MiddlewareRegistration[], MiddlewareRegistration[]];

export function middlewareReplacements(
  graph: ModuleGraph,
  handlers: ReadonlyMap<HandlerClass, ModuleClass>,
) {
  const global: Declaration[] = [];
  const local = new Map<ModuleClass, Declaration[]>();
  const attached = new Map<HandlerClass, Declaration[]>();
  const all: Declaration[] = [];
  const used = new Set<Declaration>();
  const originals = new WeakMap<MiddlewareRegistration, MiddlewareRegistration>();
  for (const owner of graph.modules) {
    for (const registration of graph.metadata.get(eventMetadata.attached, owner) ?? []) {
      if (!registration.replace) {
        continue;
      }
      const declaration = { registration, owner };
      all.push(declaration);
      if (registration.scope === "global") {
        global.push(declaration);
      } else {
        const entries = local.get(owner) ?? [];
        entries.push(declaration);
        local.set(owner, entries);
      }
    }
  }
  for (const [handler, owner] of handlers) {
    for (const registration of graph.metadata.get(eventMetadata.attached, handler) ?? []) {
      if (!registration.replace) {
        continue;
      }
      if (registration.scope === "global") {
        throw new Error(`Global middleware must be declared on a module: ${handler.name}`);
      }
      const declaration = { registration, owner };
      all.push(declaration);
      const entries = attached.get(handler) ?? [];
      entries.push(declaration);
      attached.set(handler, entries);
    }
  }
  return {
    hasReplacements: all.length > 0,
    resolve(
      handler: HandlerClass,
      owner: ModuleClass,
      groups: Groups,
      owners: Map<MiddlewareRegistration, ModuleClass>,
    ): Groups {
      const slots = new Map<string, { group: number; index: number }>();
      for (const [group, registrations] of groups.entries()) {
        for (const [index, registration] of registrations.entries()) {
          if (registration.id === undefined) {
            continue;
          }
          if (slots.has(registration.id)) {
            throw new Error(`Duplicate middleware id "${registration.id}" for ${handler.name}`);
          }
          slots.set(registration.id, { group, index });
        }
      }
      const replaced = new Set<string>();
      for (const declaration of [
        ...global,
        ...(local.get(owner) ?? []),
        ...(attached.get(handler) ?? []),
      ]) {
        const id = declaration.registration.id;
        if (id === undefined) {
          throw new Error("Middleware replacement requires an id");
        }
        const slot = slots.get(id);
        if (!slot) {
          continue;
        }
        if (replaced.has(id)) {
          throw new Error(`Conflicting middleware replacements for "${id}" on ${handler.name}`);
        }
        replaced.add(id);
        used.add(declaration);
        const entries = groups[slot.group]!;
        const original = entries[slot.index]!;
        const { replace: _replace, scope: _scope, ...replacement } = declaration.registration;
        const resolved = { ...replacement, scope: original.scope };
        entries[slot.index] = resolved;
        owners.set(resolved, declaration.owner);
        originals.set(resolved, original);
      }
      const globals = new Set(groups[0].map(({ middleware }) => middleware));
      const locals = new Set(groups[1].map(({ middleware }) => middleware));
      if (globals.size !== groups[0].length || locals.size !== groups[1].length) {
        throw new Error(
          `Middleware is registered more than once in the same scope for ${handler.name}`,
        );
      }
      for (const item of locals) {
        if (globals.has(item)) {
          throw new Error(`${item.name} is registered globally and on ${owner.name}`);
        }
      }
      for (const { middleware } of groups[2]) {
        if (globals.has(middleware) || locals.has(middleware)) {
          throw new Error(
            `${middleware.name} is registered in multiple scopes for ${handler.name}`,
          );
        }
      }
      return groups;
    },
    original(registration: MiddlewareRegistration): MiddlewareRegistration | undefined {
      return originals.get(registration);
    },
    finish(): void {
      for (const declaration of all) {
        if (!used.has(declaration)) {
          throw new Error(`Middleware replacement "${declaration.registration.id}" has no target`);
        }
      }
    },
  };
}
