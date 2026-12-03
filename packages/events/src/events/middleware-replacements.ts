import type { MetadataReader, ModuleClass } from "@effex/core/contracts";
import type { HandlerClass, MiddlewareRegistration } from "../types/events.js";
import type { DeclaredMiddleware } from "./declared-middleware.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

type Declaration = { readonly registration: MiddlewareRegistration; readonly owner: ModuleClass };
type Groups = [MiddlewareRegistration[], MiddlewareRegistration[], MiddlewareRegistration[]];
type Slots = ReadonlyMap<string, number>;
type Declarations = Map<string, Declaration[]>;

function indexSlots(
  handler: HandlerClass,
  registrations: readonly MiddlewareRegistration[],
  global?: Slots,
  local?: Slots,
): Slots {
  const slots = new Map<string, number>();
  for (const [index, { id }] of registrations.entries()) {
    if (id === undefined) {
      continue;
    }
    if (slots.has(id) || global?.has(id) || local?.has(id)) {
      throw new Error(`Duplicate middleware id "${id}" for ${handler.name}`);
    }
    slots.set(id, index);
  }
  return slots;
}

function addDeclaration(declarations: Declarations, declaration: Declaration) {
  const { id } = declaration.registration;
  if (id === undefined) {
    throw new Error("Middleware replacement requires an id");
  }
  const entries = declarations.get(id);
  if (entries) {
    entries.push(declaration);
  } else {
    declarations.set(id, [declaration]);
  }
}

function replaceEntries(
  entries: readonly Declaration[] | undefined,
  index: number,
  replace: (index: number, declaration: Declaration) => void,
): void {
  for (const declaration of entries ?? []) {
    replace(index, declaration);
  }
}

function forMatches(
  declarations: Declarations | undefined,
  slots: Slots,
  replace: (index: number, declaration: Declaration) => void,
): void {
  if (!declarations || declarations.size === 0 || slots.size === 0) {
    return;
  }
  if (declarations.size <= slots.size) {
    for (const [id, entries] of declarations) {
      const index = slots.get(id);
      if (index !== undefined) {
        replaceEntries(entries, index, replace);
      }
    }
  } else {
    for (const [id, index] of slots) {
      replaceEntries(declarations.get(id), index, replace);
    }
  }
}

function assertUniqueScopes(handler: HandlerClass, owner: ModuleClass, groups: Groups): void {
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
      throw new Error(`${middleware.name} is registered in multiple scopes for ${handler.name}`);
    }
  }
}

function addModuleDeclarations(
  declared: readonly DeclaredMiddleware[],
  global: Declarations,
  local: Map<ModuleClass, Declarations>,
  all: Declaration[],
): void {
  for (const { registration, owner } of declared) {
    if (!registration.replace) {
      continue;
    }
    const declaration = { registration, owner };
    all.push(declaration);
    if (registration.scope === "global") {
      addDeclaration(global, declaration);
    } else {
      const entries = local.get(owner) ?? new Map();
      addDeclaration(entries, declaration);
      local.set(owner, entries);
    }
  }
}

function addHandlerDeclarations(
  handlers: ReadonlyMap<HandlerClass, ModuleClass>,
  reader: MetadataReader,
  attached: Map<HandlerClass, Declarations>,
  all: Declaration[],
): void {
  for (const [handler, owner] of handlers) {
    for (const registration of reader.get(eventMetadata.attached, handler) ?? []) {
      if (!registration.replace) {
        continue;
      }
      if (registration.scope === "global") {
        throw new Error(`Global middleware must be declared on a module: ${handler.name}`);
      }
      const declaration = { registration, owner };
      all.push(declaration);
      const entries = attached.get(handler) ?? new Map();
      addDeclaration(entries, declaration);
      attached.set(handler, entries);
    }
  }
}

export function middlewareReplacements(
  declared: readonly DeclaredMiddleware[],
  reader: MetadataReader,
  handlers: ReadonlyMap<HandlerClass, ModuleClass>,
) {
  const global: Declarations = new Map();
  const local = new Map<ModuleClass, Declarations>();
  const attached = new Map<HandlerClass, Declarations>();
  const all: Declaration[] = [];
  const used = new Set<Declaration>();
  const originals = new WeakMap<MiddlewareRegistration, MiddlewareRegistration>();
  let globalSlots: Slots | undefined;
  const moduleSlots = new Map<ModuleClass, Slots>();
  addModuleDeclarations(declared, global, local, all);
  addHandlerDeclarations(handlers, reader, attached, all);
  return {
    hasReplacements: all.length > 0,
    resolve(
      handler: HandlerClass,
      owner: ModuleClass,
      groups: Groups,
      owners: Map<MiddlewareRegistration, ModuleClass>,
    ): Groups {
      globalSlots ??= indexSlots(handler, groups[0]);
      let ownerSlots = moduleSlots.get(owner);
      if (!ownerSlots) {
        ownerSlots = indexSlots(handler, groups[1], globalSlots);
        moduleSlots.set(owner, ownerSlots);
      }
      const handlerSlots = indexSlots(handler, groups[2], globalSlots, ownerSlots);
      const sources = [global, local.get(owner), attached.get(handler)];
      let modified = false;
      for (const [group, slots] of [globalSlots, ownerSlots, handlerSlots].entries()) {
        const entries = groups[group]!;
        const replace = (sourceLevel: number, index: number, declaration: Declaration) => {
          const original = entries[index]!;
          if (sourceLevel < group) {
            const scopes = ["global", "module", "handler"];
            throw new Error(
              `Middleware replacement "${original.id}" from ${scopes[sourceLevel]} scope cannot replace ${scopes[group]} middleware on ${handler.name}`,
            );
          }
          if (originals.has(original)) {
            throw new Error(
              `Conflicting middleware replacements for "${original.id}" on ${handler.name}`,
            );
          }
          const source = declaration.registration;
          const replacement: Omit<MiddlewareRegistration, "replace" | "scope"> = {
            middleware: source.middleware,
            ...("id" in source ? { id: source.id } : {}),
            ...("parameters" in source ? { parameters: source.parameters } : {}),
          };
          const resolved = { ...replacement, scope: original.scope };
          entries[index] = resolved;
          owners.set(resolved, declaration.owner);
          originals.set(resolved, original);
          used.add(declaration);
          modified = true;
        };
        for (const [sourceLevel, source] of sources.entries()) {
          forMatches(source, slots, (index, declaration) =>
            replace(sourceLevel, index, declaration),
          );
        }
      }
      if (!modified) {
        return groups;
      }
      assertUniqueScopes(handler, owner, groups);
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
