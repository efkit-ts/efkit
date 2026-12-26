import type * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type { OwnedProvider } from "../composition/compose.js";
import type { BootstrapProviderPlanner } from "../providers/bootstrap-provider-planner.js";
import type { DefaultModuleComposer } from "../services/default-module-composer.js";
import type { EffectRuntimeResources } from "../services/effect-runtime-resources.js";
import type { ApplicationSettings } from "./configuration.js";
import type {
  ApplicationContext,
  ApplicationHookContext,
  ModuleClass,
  ModuleConfig,
  ModuleContext,
  ModuleDefinition,
  ModuleGraph,
  ModuleRuntime,
  RuntimeServices,
  Token,
} from "./core.js";

export interface StartupDefinition {
  readonly graph: ModuleGraph;
  readonly providers: readonly OwnedProvider[];
  readonly implicitProviders: ReadonlySet<OwnedProvider>;
  readonly rootConfiguration: readonly unknown[];
  readonly readonlyTokens: ReadonlySet<Token>;
  readonly applicationConfig?: ApplicationSettings;
  readonly hasProviderDeclarations: boolean;
  readonly planner: BootstrapProviderPlanner;
  setResolvedGraph(graph: ModuleGraph): void;
}

export interface StagedModuleRuntime extends ModuleRuntime {
  readonly composer: DefaultModuleComposer;
  readonly resources: EffectRuntimeResources;
}

export interface PreparedRuntime {
  readonly graph: ModuleGraph;
  readonly configs: ReadonlyMap<ModuleClass, ModuleConfig>;
  readonly initHooks: ReadonlyMap<ModuleClass, (...args: never[]) => unknown>;
  readonly hasProviderDeclarations: boolean;
  readonly applicationConfig: ApplicationSettings;
  getFor<T>(owner: ModuleClass, token: Token<T>): T;
  contextFor(owner: ModuleClass): Context.Context<never>;
  projectContext(owner: ModuleClass, context: Context.Context<never>): Context.Context<never>;
  hookContext(
    owner: ModuleClass,
    base: ApplicationContext,
    declaring: boolean,
  ): {
    readonly context: ApplicationHookContext;
    readonly module: ModuleContext;
    release(): void;
  };
  commitEffect(): Effect.Effect<
    {
      readonly definition: ModuleDefinition;
      readonly services: RuntimeServices;
    },
    unknown
  >;
  closeEffect(): Effect.Effect<void, unknown>;
}
