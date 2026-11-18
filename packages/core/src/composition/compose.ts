import { createModuleGraph } from "./module-graph.js";
import { isConfigurable } from "./is-configurable.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import type { MetadataReader } from "../services/metadata-registry.js";
import type {
  ModuleClass,
  ModuleContribution,
  ModuleGraph,
  ModuleApplicationLayer,
  ModuleExecution,
  Provider,
  Token,
} from "../types/core.js";

export interface OwnedProvider {
  readonly provider: Provider;
  readonly owners?: ReadonlySet<ModuleClass>;
}

function addService(
  services: Map<ModuleClass, Set<ModuleClass>>,
  service: ModuleClass,
  owner: ModuleClass,
) {
  const owners = services.get(service) ?? new Set();
  owners.add(owner);
  services.set(service, owners);
}

function applyContribution(
  module: ModuleClass,
  contribution: ModuleContribution | undefined,
  graph: ModuleGraph,
  providers: OwnedProvider[],
  services: Map<ModuleClass, Set<ModuleClass>>,
  grants: Map<ModuleClass, Set<Token>>,
) {
  for (const provider of contribution?.provide ?? []) {
    providers.push({ provider, owners: new Set([module]) });
  }
  for (const { owner, provider } of contribution?.ownedProviders ?? []) {
    if (!graph.visible.has(owner)) {
      throw new Error(`Unknown provider owner: ${owner.name}`);
    }
    providers.push({ provider, owners: new Set([owner]) });
  }
  for (const service of contribution?.services ?? []) {
    addService(services, service, module);
  }
  for (const { owner, service } of contribution?.ownedServices ?? []) {
    if (!graph.visible.has(owner)) {
      throw new Error(`Unknown service owner: ${owner.name}`);
    }
    addService(services, service, owner);
  }
  for (const { owner, token } of contribution?.grants ?? []) {
    if (!graph.visible.has(owner)) {
      throw new Error(`Unknown grant owner: ${owner.name}`);
    }
    const tokens = grants.get(owner) ?? new Set();
    tokens.add(token);
    grants.set(owner, tokens);
  }
}

function bindServices(
  services: ReadonlyMap<ModuleClass, ReadonlySet<ModuleClass>>,
  providers: OwnedProvider[],
  graph: ModuleGraph,
) {
  const explicit = new Map(providers.map((entry) => [entry.provider.token, entry]));
  for (const [service, owners] of services) {
    const binding = explicit.get(service);
    if (binding) {
      for (const owner of owners) {
        if (!canAccessProvider(owner, service, binding.owners, graph)) {
          throw new Error(`${owner.name} cannot access provider: ${service.name}`);
        }
      }
    } else {
      providers.push({ provider: { token: service, useClass: service }, owners });
    }
  }
}

function configureModule(
  module: ModuleClass,
  options: readonly unknown[],
  graph: ModuleGraph,
): ModuleContribution | undefined {
  if (isConfigurable(module)) {
    return module.configure(options, graph);
  }
  if (module.configure !== undefined && module.configure !== null) {
    throw new TypeError(`${module.name}.configure must be a function`);
  }
  return undefined;
}

function freezeOptions(options: readonly unknown[]): readonly unknown[] {
  const values: unknown[] = [];
  for (const value of options) {
    if (value !== undefined) {
      values.push(
        value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype
          ? Object.freeze({ ...value })
          : value,
      );
    }
  }
  return Object.freeze(values);
}

function addApplicationLayers(
  module: ModuleClass,
  layers: readonly ModuleApplicationLayer[],
  graph: ModuleGraph,
  applications: (ModuleApplicationLayer & { readonly owner: ModuleClass })[],
) {
  for (const layer of layers) {
    const owner = layer.owner ?? module;
    if (!graph.visible.has(owner)) {
      throw new Error(`Unknown layer owner: ${owner.name}`);
    }
    applications.push({ ...layer, owner });
  }
}

export function compose(
  root: ModuleClass,
  metadata: MetadataReader,
  rootConfiguration: readonly unknown[] = [],
) {
  const { graph, grants, configuration } = createModuleGraph(root, metadata);
  const providers: OwnedProvider[] = [];
  const services = new Map<ModuleClass, Set<ModuleClass>>();
  const globals = new Set<ModuleClass>();
  const applicationLayers: (ModuleApplicationLayer & { readonly owner: ModuleClass })[] = [];
  const executions: (ModuleExecution & { readonly owner: ModuleClass })[] = [];
  for (const module of graph.modules) {
    addService(services, module, module);
    if (metadata.get(coreMetadata.module, module)?.visibility === "global") {
      globals.add(module);
    }
  }
  for (const module of graph.modules) {
    const options = configuration.get(module) ?? [];
    if (module === root) {
      options.push(...rootConfiguration);
    }
    configuration.set(module, options);
    const contribution = configureModule(module, options, graph);
    applyContribution(module, contribution, graph, providers, services, grants);
    if (contribution && "applicationConfig" in contribution) {
      throw new TypeError(`${module.name} cannot change application settings`);
    }
    for (const execution of contribution?.executions ?? []) {
      executions.push({ ...execution, owner: module });
    }
    addApplicationLayers(module, contribution?.applicationLayers ?? [], graph, applicationLayers);
  }
  bindServices(services, providers, graph);
  const moduleOptions = new Map<ModuleClass, readonly unknown[]>();
  for (const module of graph.modules) {
    moduleOptions.set(module, freezeOptions(configuration.get(module) ?? []));
  }
  return {
    graph,
    providers,
    configuration: moduleOptions,
    globals,
    applicationLayers,
    executions,
  };
}
