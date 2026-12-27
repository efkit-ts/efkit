import type * as Context from "effect/Context";
import type * as Layer from "effect/Layer";
import type { ApplicationModuleSettings } from "../types/configuration.js";
import type {
  ApplicationContext,
  ApplicationHookContext,
  LoggerInstall,
  ModuleClass,
  ModuleConfig,
  ModuleGraph,
  ModuleContext,
  ModuleUse,
  Provider,
  ServiceClass,
  Token,
} from "../types/core.js";
import type { OwnedProvider } from "./compose.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { isReadonlyToken } from "../providers/is-readonly-token.js";
import { normalizeLayer } from "../providers/normalize-layer.js";
import { tokenName } from "../providers/token-name.js";
import { ConfigService } from "../services/config-service.js";
import { LoggingService } from "../services/logging-service.js";
import { DECLARATION_WRITER } from "./declaration-writer.js";

/** The keyed readers of the owner-scoped settings service, called with a runtime-validated key. */
type SettingReader = {
  hasModuleSetting(key: string): boolean;
  getModuleSetting(key: string): unknown;
};

function isRegistration(value: unknown): value is ModuleUse {
  return (
    typeof value === "object" &&
    value !== null &&
    "owner" in value &&
    "source" in value &&
    (value.source === "import" || value.source === "root")
  );
}

export function createDeclarationQueue(
  graph: ModuleGraph,
  readonlyTokens: ReadonlySet<Token>,
  getFor: <T>(owner: ModuleClass, token: Token<T>) => T,
  configs: ReadonlyMap<ModuleClass, ModuleConfig> = new Map(),
) {
  const providers: OwnedProvider[] = [];
  const services = new Map<
    ServiceClass,
    { readonly owners: Set<ModuleClass>; readonly receivers: Set<ModuleClass> }
  >();
  const loggerInstalls: (LoggerInstall & { readonly owner: ModuleClass })[] = [];
  let sealed = false;

  function assertOwner(owner: ModuleClass): void {
    if (!graph.visible.has(owner)) {
      throw new Error(`Unknown declaration owner: ${owner.name}`);
    }
  }
  function addProvider(owner: ModuleClass, provider: Provider, receiver?: ModuleClass): void {
    assertOwner(owner);
    if (isReadonlyToken(provider.token, readonlyTokens)) {
      throw new TypeError(`Application service is read-only: ${tokenName(provider.token)}`);
    }
    providers.push({
      provider,
      owners: new Set([owner]),
      ...(receiver ? { receivers: new Set([receiver]) } : {}),
    });
  }
  function addService(service: ServiceClass, owner: ModuleClass, receiver?: ModuleClass): void {
    assertOwner(owner);
    const entry = services.get(service) ?? { owners: new Set(), receivers: new Set() };
    entry.owners.add(owner);
    if (receiver) {
      entry.receivers.add(receiver);
    }
    services.set(service, entry);
  }
  return {
    hookContext(owner: ModuleClass, base: ApplicationContext, declaring: boolean) {
      assertOwner(owner);
      const own = new Set<unknown>(configs.get(owner)?.registrations);
      let active = declaring;
      const assertActive = () => {
        if (!active || sealed) {
          throw new Error("Module declarations may only be staged during an active init hook");
        }
      };
      function useLayer<T>(service: ServiceClass<T>, registration: ModuleUse): void;
      function useLayer<T>(provider: Provider<T>, registration: ModuleUse): void;
      function useLayer<O, E, R>(layer: Layer.Layer<O, E, R>): void;
      function useLayer<I, T>(token: Context.Key<I, T>, value: NoInfer<T>): void;
      function useLayer<S extends Context.Key<unknown, unknown>>(
        provider: { readonly token: S } & NoInfer<Provider<S["Service"]>>,
      ): void;
      function useLayer<T>(token: Token<T>, value: NoInfer<T>): void;
      function useLayer<T>(service: ServiceClass<T>): void;
      function useLayer<T>(provider: Provider<T>): void;
      function useLayer<T>(
        input: Token<T> | Provider<T> | Layer.Layer<never, unknown, unknown>,
        ...value: [] | [T]
      ): void {
        assertActive();
        const [registration] = value;
        if (isRegistration(registration)) {
          if (!own.has(registration)) {
            throw new Error(`${owner.name} cannot use another module's registration`);
          }
          const provider = normalizeLayer(input, []);
          if ("useLayer" in provider) {
            throw new TypeError("A native Layer cannot be handed through a registration");
          }
          if (typeof input === "function" && "use" in provider && provider.use === input) {
            addService(input as ServiceClass, registration.owner, owner);
          } else {
            addProvider(registration.owner, provider, owner);
          }
          return;
        }
        addProvider(owner, normalizeLayer(input, value));
      }
      const context: ApplicationHookContext = {
        metadata: graph.metadata,
        root: graph.root,
        get config() {
          return base.config;
        },
        get store() {
          return base.store;
        },
        get result() {
          return base.result;
        },
        set result(value) {
          base.result = value;
        },
        get: <T>(token: Token<T>): T => getFor(owner, token),
        useLayer,
      };
      const uses = configs.get(owner)?.registrations ?? [];
      let logger: LoggingService | undefined;
      // Core declares no settings key, so the typed readers are reached through their runtime contract.
      const settings = () => getFor(owner, ConfigService) as SettingReader;
      const module: ModuleContext = {
        module: owner,
        uses,
        registrations: uses,
        get logger() {
          logger ??= getFor(owner, LoggingService).child({ module: owner.name });
          return logger;
        },
        get: <T>(token: Token<T>): T => getFor(owner, token),
        useLayer,
        hasModuleSetting: (key: keyof ApplicationModuleSettings) =>
          settings().hasModuleSetting(key),
        getModuleSetting: <K extends keyof ApplicationModuleSettings>(key: K) =>
          settings().getModuleSetting(key) as ApplicationModuleSettings[K],
      };
      const write = (registration: ModuleUse, install: LoggerInstall) => {
        assertActive();
        if (!own.has(registration)) {
          throw new Error(`${owner.name} cannot use another module's registration`);
        }
        assertOwner(registration.owner);
        loggerInstalls.push({ ...install, owner: registration.owner });
      };
      Object.defineProperty(context, DECLARATION_WRITER, { value: write });
      Object.defineProperty(module, DECLARATION_WRITER, { value: write });
      return {
        context,
        module,
        release() {
          active = false;
        },
      };
    },
    seal(
      initial: readonly OwnedProvider[],
      implicitProviders: ReadonlySet<OwnedProvider> = new Set(),
    ) {
      if (sealed) {
        throw new Error("Module declarations are already sealed");
      }
      sealed = true;
      const combined = [...initial];
      const explicit = new Map(combined.map((entry) => [entry.provider.token, entry]));
      for (const candidate of providers) {
        const previous = explicit.get(candidate.provider.token);
        if (previous && implicitProviders.has(previous)) {
          for (const owner of previous.owners ?? []) {
            if (!canAccessProvider(owner, candidate.owners, graph, candidate.receivers)) {
              throw new Error(
                `${owner.name} cannot access provider: ${tokenName(candidate.provider.token)}`,
              );
            }
          }
          combined.splice(combined.indexOf(previous), 1);
          combined.push(candidate);
          explicit.set(candidate.provider.token, candidate);
        } else if (previous && candidate.provider.replace) {
          for (const owner of candidate.owners ?? []) {
            if (!canAccessProvider(owner, previous.owners, graph, previous.receivers)) {
              throw new Error(
                `${owner.name} cannot replace provider: ${tokenName(candidate.provider.token)}`,
              );
            }
          }
          const replacement = {
            provider: candidate.provider,
            ...(previous.owners ? { owners: previous.owners } : {}),
            ...(candidate.receivers ? { receivers: candidate.receivers } : {}),
          };
          combined.push(replacement);
          explicit.set(candidate.provider.token, replacement);
        } else {
          combined.push(candidate);
          explicit.set(candidate.provider.token, candidate);
        }
      }
      for (const [service, { owners, receivers }] of services) {
        const binding = explicit.get(service);
        if (binding) {
          for (const owner of owners) {
            if (!canAccessProvider(owner, binding.owners, graph, binding.receivers)) {
              throw new Error(`${owner.name} cannot access provider: ${service.name}`);
            }
          }
          if (receivers.size) {
            const shared = {
              ...binding,
              receivers: new Set([...(binding.receivers ?? []), ...receivers]),
            };
            combined.splice(combined.indexOf(binding), 1, shared);
            explicit.set(service, shared);
          }
        } else {
          combined.push({
            provider: { token: service, use: service },
            owners,
            ...(receivers.size ? { receivers } : {}),
          });
        }
      }
      return { graph, providers: combined, loggerInstalls };
    },
  };
}
