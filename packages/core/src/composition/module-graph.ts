import type { MetadataReader } from "../services/metadata-registry.js";
import type { ModuleClass, ModuleGraph, ModuleUse } from "../types/core.js";
import type { OwnedProvider } from "./compose.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { moduleIdentity } from "./module-identity.js";

function collectImports(root: ModuleClass, metadata: MetadataReader) {
  const modules: ModuleClass[] = [];
  const uses: ModuleUse[] = [];
  const earlyProviders: OwnedProvider[] = [];
  const visiting: ModuleClass[] = [];
  const positions = new Map<ModuleClass, number>();
  const visited = new Set<ModuleClass>();
  function visit(module: ModuleClass): void {
    if (!metadata.has(coreMetadata.module, module)) {
      throw new TypeError(`${module.name} must be marked with @Module()`);
    }
    const cycle = positions.get(module);
    if (cycle !== undefined) {
      throw new Error(
        `Module cycle: ${[...visiting.slice(cycle), module].map((item) => item.name).join(" -> ")}`,
      );
    }
    if (visited.has(module)) {
      return;
    }
    positions.set(module, visiting.length);
    visiting.push(module);
    for (const declaration of metadata.get(coreMetadata.imports, module) ?? []) {
      if (declaration.kind === "provider") {
        earlyProviders.push({ provider: declaration.provider, owners: new Set([module]) });
        continue;
      }
      const use = declaration.registration;
      // A root-only module is imported by the application root alone, wherever the import sits.
      if (module !== root && metadata.get(coreMetadata.module, use.module)?.rootOnly === true) {
        throw new Error(
          `${use.module.name} is root-only: import it from the application root, not from ${module.name}`,
        );
      }
      uses.push({ owner: module, ...use });
      visit(use.module);
    }
    visiting.pop();
    positions.delete(module);
    visited.add(module);
    modules.push(module);
  }
  visit(root);
  return { modules, uses, earlyProviders };
}

function indexImports(uses: readonly ModuleUse[]) {
  const imports = new Map<ModuleClass, ModuleUse[]>();
  const parents = new Map<ModuleClass, ModuleUse[]>();
  const shared = new Map<ModuleClass, ModuleClass[]>();
  for (const use of uses) {
    const imported = imports.get(use.owner) ?? [];
    imported.push(use);
    imports.set(use.owner, imported);
    const owners = parents.get(use.module) ?? [];
    owners.push(use);
    parents.set(use.module, owners);
    if (use.visibility?.shared) {
      const siblings = shared.get(use.owner) ?? [];
      siblings.push(use.module);
      shared.set(use.owner, siblings);
    }
  }
  return { imports, parents, shared };
}

function moduleVisibility(
  modules: readonly ModuleClass[],
  index: ReturnType<typeof indexImports>,
  globals: readonly ModuleClass[],
) {
  const sharedTargets = new Set([...index.shared.values()].flat());
  const sharedAncestors = new Map<ModuleClass, ReadonlySet<ModuleClass>>();
  if (sharedTargets.size > 0) {
    for (let position = modules.length - 1; position >= 0; position--) {
      const module = modules[position]!;
      let inherited: ReadonlySet<ModuleClass> | undefined;
      let additions: Set<ModuleClass> | undefined;
      for (const { owner } of index.parents.get(module) ?? []) {
        const parentAncestors = sharedAncestors.get(owner);
        if (!inherited && !additions && parentAncestors) {
          inherited = parentAncestors;
        } else {
          for (const ancestor of parentAncestors ?? []) {
            if (!(additions ?? inherited)?.has(ancestor)) {
              additions ??= new Set(inherited);
              additions.add(ancestor);
            }
          }
        }
        if (sharedTargets.has(owner) && !(additions ?? inherited)?.has(owner)) {
          additions ??= new Set(inherited);
          additions.add(owner);
        }
      }
      const ancestors = additions ?? inherited;
      if (ancestors) {
        sharedAncestors.set(module, ancestors);
      }
    }
  }
  const inherited = new Map<ModuleClass, Set<ModuleClass>>();
  function inheritedFor(module: ModuleClass): Set<ModuleClass> {
    const previous = inherited.get(module);
    if (previous) {
      return previous;
    }
    const parents = index.parents.get(module) ?? [];
    const first = parents[0]?.owner;
    let result = first ? inheritedFor(first) : new Set<ModuleClass>();
    const shared = first ? index.shared.get(first) : undefined;
    if (shared?.length || parents.length > 1) {
      result = new Set(result);
      for (const item of shared ?? []) {
        result.add(item);
      }
    }
    for (let indexOfParent = 1; indexOfParent < parents.length; indexOfParent++) {
      if (result.size === 0) {
        break;
      }
      const owner = parents[indexOfParent]!.owner;
      const path = inheritedFor(owner);
      const siblings = index.shared.get(owner);
      for (const item of result) {
        if (!path.has(item) && !siblings?.includes(item)) {
          result.delete(item);
        }
      }
    }
    inherited.set(module, result);
    return result;
  }
  const visible = new Map<ModuleClass, Set<ModuleClass>>();
  for (const module of modules) {
    const accessible = new Set([module]);
    for (const module of globals) {
      accessible.add(module);
    }
    for (const shared of inheritedFor(module)) {
      if (!sharedAncestors.get(module)?.has(shared)) {
        accessible.add(shared);
      }
    }
    for (const use of index.imports.get(module) ?? []) {
      accessible.add(use.module);
    }
    visible.set(module, accessible);
  }
  return visible;
}

function moduleRequirements(modules: readonly ModuleClass[], metadata: MetadataReader) {
  const requirements = new Map<ModuleClass, readonly ModuleClass[]>();
  for (const module of modules) {
    const declared = metadata.get(coreMetadata.module, module)?.deps ?? [];
    const deps = typeof declared === "function" ? declared() : declared;
    if (!Array.isArray(deps) || deps.some((dependency) => typeof dependency !== "function")) {
      throw new TypeError(`${module.name} module dependencies must be classes`);
    }
    requirements.set(module, deps);
  }
  return requirements;
}

function orderModules(
  root: ModuleClass,
  imports: ReadonlyMap<ModuleClass, readonly ModuleUse[]>,
  requirements: ReadonlyMap<ModuleClass, readonly ModuleClass[]>,
) {
  const ordered: ModuleClass[] = [];
  const visiting: ModuleClass[] = [];
  const positions = new Map<ModuleClass, number>();
  const visited = new Set<ModuleClass>();
  function visit(module: ModuleClass): void {
    const cycle = positions.get(module);
    if (cycle !== undefined) {
      throw new Error(
        `Module cycle: ${[...visiting.slice(cycle), module].map((item) => item.name).join(" -> ")}`,
      );
    }
    if (visited.has(module)) {
      return;
    }
    positions.set(module, visiting.length);
    visiting.push(module);
    for (const use of imports.get(module) ?? []) {
      visit(use.module);
    }
    for (const dependency of requirements.get(module) ?? []) {
      if (requirements.has(dependency)) {
        visit(dependency);
      }
    }
    visiting.pop();
    positions.delete(module);
    visited.add(module);
    ordered.push(module);
  }
  visit(root);
  return ordered;
}

/** Two different module classes may not claim one identity; one class may be used repeatedly. */
function assertUniqueIdentities(modules: readonly ModuleClass[], metadata: MetadataReader): void {
  const owners = new Map<string, ModuleClass>();
  for (const module of modules) {
    const identity = moduleIdentity(metadata.get(coreMetadata.module, module));
    const previous = identity === undefined ? undefined : owners.get(identity);
    if (previous !== undefined && previous !== module) {
      throw new Error(
        `Module identity "${identity}" is declared by both ${previous.name} and ${module.name}`,
      );
    }
    if (identity !== undefined) {
      owners.set(identity, module);
    }
  }
}

/**
 * A unique module admits one non-shared use per importer, however each use is configured.
 * Shared uses are the module's designed multiplicity; uses under different importers are nested.
 */
function assertUniqueUses(uses: readonly ModuleUse[], metadata: MetadataReader): void {
  const seen = new Map<ModuleClass, Set<ModuleClass>>();
  for (const use of uses) {
    if (use.visibility?.shared || metadata.get(coreMetadata.module, use.module)?.unique !== true) {
      continue;
    }
    const modules = seen.get(use.owner) ?? new Set<ModuleClass>();
    if (modules.has(use.module)) {
      throw new Error(
        `${use.module.name} is unique: ${use.owner.name} uses it more than once; ` +
          "declare it once or share it",
      );
    }
    modules.add(use.module);
    seen.set(use.owner, modules);
  }
}

export function createModuleGraph(root: ModuleClass, metadata: MetadataReader) {
  const { modules, uses, earlyProviders } = collectImports(root, metadata);
  assertUniqueUses(uses, metadata);
  const index = indexImports(uses);
  assertUniqueIdentities(modules, metadata);
  // Only a class declaration makes a module visible application-wide, wherever it is imported.
  const globals = modules.filter(
    (module) => metadata.get(coreMetadata.module, module)?.visibility === "global",
  );
  const visible = moduleVisibility(modules, index, globals);
  const requirements = moduleRequirements(modules, metadata);
  const ordered = orderModules(root, index.imports, requirements);
  for (const [module, dependencies] of requirements) {
    for (const dependency of dependencies) {
      if (!visible.get(module)?.has(dependency)) {
        throw new Error(`${module.name} requires inaccessible module: ${dependency.name}`);
      }
    }
  }
  const graph: ModuleGraph = Object.freeze({
    root,
    modules: Object.freeze(ordered),
    uses: Object.freeze(uses),
    metadata,
    visible,
  });
  return { graph, earlyProviders };
}
