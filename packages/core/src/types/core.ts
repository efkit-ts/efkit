import type { Awaitable, Class, ServiceClass, TypedToken } from "@effex/utils";
import type { Context, Effect, Layer, Scope } from "effect";
import type { LifecycleRunner } from "../services/lifecycle-runner.js";
import type { LifecycleStore } from "../services/lifecycle-store.js";
import type { MetadataReader } from "../services/metadata-registry.js";
import type { InvocationResult } from "./invocation.js";

export type { Awaitable, Class, ServiceClass } from "@effex/utils";

export type InjectionToken<T> = TypedToken<T>;
export type Token<T = unknown> = Class<T> | InjectionToken<T> | Context.Key<unknown, T>;

interface ProviderLifecycle<T> {
  readonly useLayer?: never;
  dispose?(value: T): InvocationResult<void>;
}
interface ProviderRegistration {
  readonly replace?: boolean;
}

export interface ClassProvider<T = unknown> extends ProviderLifecycle<T>, ProviderRegistration {
  readonly token: Token<T>;
  readonly useClass: ServiceClass<T>;
  readonly useValue?: never;
  readonly useFactory?: never;
  readonly useEffect?: never;
}

export interface ValueProvider<T = unknown> extends ProviderRegistration {
  readonly useLayer?: never;
  readonly token: Token<T>;
  readonly useValue: T;
  readonly useClass?: never;
  readonly useFactory?: never;
  readonly useEffect?: never;
  readonly dispose?: never;
}

export interface FactoryProvider<T = unknown> extends ProviderLifecycle<T>, ProviderRegistration {
  readonly token: Token<T>;
  readonly inject?: readonly Token[];
  readonly useFactory: (...dependencies: never[]) => Awaitable<T>;
  readonly useClass?: never;
  readonly useValue?: never;
  readonly useEffect?: never;
}

export interface EffectProvider<T = unknown, R = unknown>
  extends ProviderLifecycle<T>, ProviderRegistration {
  readonly token: Token<T>;
  readonly inject?: readonly Token[];
  readonly useEffect: (...dependencies: never[]) => Effect.Effect<T, unknown, Scope.Scope | R>;
  readonly useClass?: never;
  readonly useValue?: never;
  readonly useFactory?: never;
}

export interface LayerProvider extends ProviderRegistration {
  readonly token: Token<Context.Context<never>>;
  readonly useLayer: Layer.Layer<never, unknown, unknown>;
  readonly useClass?: never;

  readonly useValue?: never;
  readonly useFactory?: never;
  readonly useEffect?: never;
  readonly dispose?: never;
}

export type Provider<T = unknown> =
  | ClassProvider<T>
  | ValueProvider<T>
  | FactoryProvider<T>
  | EffectProvider<T>
  | LayerProvider;

export interface ModuleContribution {
  readonly executions?: readonly ModuleExecution[];
  readonly applicationLayers?: readonly ModuleApplicationLayer[];
  readonly provide?: readonly Provider[];
  readonly services?: readonly ServiceClass[];
  readonly ownedProviders?: readonly { readonly owner: ModuleClass; readonly provider: Provider }[];
  readonly ownedServices?: readonly {
    readonly owner: ModuleClass;
    readonly service: ServiceClass;
  }[];
  readonly grants?: readonly { readonly owner: ModuleClass; readonly token: Token }[];
}

export interface ModuleExecution {
  readonly inject?: readonly Token[];
  readonly execute: (...dependencies: never[]) => Awaitable<unknown>;
}

export interface ModuleApplicationLayer {
  readonly owner?: ModuleClass;
  readonly inject?: readonly Token[];
  readonly useFactory: (...dependencies: never[]) => Layer.Layer<never, unknown, unknown>;
}

export interface ConfigurableModule<Options = unknown> extends ServiceClass {
  configure(options: readonly Options[], graph: ModuleGraph): ModuleContribution;
}

export type ModuleClass = ServiceClass & {
  configure?(options: readonly unknown[], graph: ModuleGraph): ModuleContribution;
  readonly moduleOptions?: ModuleOptionsDeclaration<unknown>;
};

export interface ModuleOptionsDeclaration<Options> {
  readonly _options?: Options;
}

export interface ModuleOptionsDefinition {
  readonly deps?: readonly ModuleClass[] | (() => readonly ModuleClass[]);
  readonly visibility?: "global" | undefined;
}

export interface ModuleVisibility {
  readonly shared?: boolean;
  readonly global?: boolean;
}

export interface ModuleRegistration {
  readonly module: ModuleClass;
  readonly options?: unknown;
  readonly visibility?: ModuleVisibility;
}

export interface ModuleUse extends ModuleRegistration {
  readonly owner: ModuleClass;
}

export interface ModuleGraph {
  readonly root: ModuleClass;
  readonly modules: readonly ModuleClass[];
  readonly uses: readonly ModuleUse[];
  readonly metadata: MetadataReader;
  readonly visible: ReadonlyMap<ModuleClass, ReadonlySet<ModuleClass>>;
  readonly grants: ReadonlyMap<ModuleClass, ReadonlySet<Token>>;
}

export interface LazyModuleOptionsFactory<
  Options,
  Deps extends readonly ModuleClass[] = readonly ModuleClass[],
> {
  readonly useFactory: (
    ...dependencies: {
      readonly [K in keyof Deps]: readonly ModuleConfiguration<Deps[K]>[];
    }
  ) => Options;
  readonly inject?: Deps;
}

export type ModuleOptions<M, Deps extends readonly ModuleClass[] = []> = M extends
  | ConfigurableModule
  | { readonly moduleOptions: ModuleOptionsDeclaration<unknown> }
  ? undefined extends ModuleConfiguration<M>
    ? [options?: ModuleConfiguration<M> | LazyModuleOptionsFactory<ModuleConfiguration<M>, Deps>]
    : [options: ModuleConfiguration<M> | LazyModuleOptionsFactory<ModuleConfiguration<M>, Deps>]
  : [];

export type ModuleConfiguration<M> = M extends {
  configure(options: readonly (infer O)[], graph: ModuleGraph): ModuleContribution;
}
  ? O
  : M extends { readonly moduleOptions: ModuleOptionsDeclaration<infer O> }
    ? O
    : never;

export interface LifecycleContext {
  readonly store: LifecycleStore;
  readonly parent?: LifecycleContext;
  result: unknown;
}

export interface LifecycleStage<C extends LifecycleContext> {
  readonly name: string;
  readonly captureResult?: boolean;
  readonly hooks: readonly ((context: C) => Awaitable<unknown>)[];
}

export interface LifecycleDefinition<C extends LifecycleContext> {
  readonly name: string;
  readonly context: (store: LifecycleStore) => C;
  readonly stages: readonly LifecycleStage<C>[];
}

export type LifecycleExecution<C extends LifecycleContext> = (
  context: LifecycleDefinition<C>["context"],
) => Effect.Effect<unknown, unknown>;

export interface ApplicationContext extends LifecycleContext {
  readonly config: Readonly<Record<string, unknown>>;
  get<I, S>(token: Context.Key<I, S>): S;
  get<T>(token: Token<T>): T;
}

export type ApplicationHookContext = ApplicationContext;

export interface ModuleLifecycle {
  onStartupInit?(context: ApplicationHookContext): InvocationResult<void>;
  onStartupStart?(context: ApplicationHookContext): InvocationResult<void>;
  onStartupReady?(context: ApplicationHookContext): InvocationResult<void>;
  onShutdownStop?(context: ApplicationHookContext): InvocationResult<void>;
  onShutdownDrain?(context: ApplicationHookContext): InvocationResult<void>;
  onShutdownDispose?(): InvocationResult<void>;
}

export interface InjectionDefinition {
  readonly dependencies: () => readonly Token[];
  readonly construct?: (dependencies: readonly unknown[]) => unknown;
}

export interface ProviderPlan {
  readonly provider: Provider;
  readonly owners?: ReadonlySet<ModuleClass>;
  readonly dependencies: readonly Token[];
  readonly construct?: (dependencies: readonly unknown[]) => unknown;
  readonly module: boolean;
}

export interface ModuleDefinition {
  readonly graph: ModuleGraph;
  readonly providers: readonly ProviderPlan[];
  readonly applicationConfig?: Readonly<Record<string, unknown>>;
  readonly configuration?: ReadonlyMap<ModuleClass, readonly unknown[]>;
  readonly globals?: ReadonlySet<ModuleClass>;
  readonly readonlyTokens?: ReadonlySet<Token>;
  readonly executions?: readonly (ModuleExecution & { readonly owner: ModuleClass })[];
  readonly applicationLayers?: readonly (ModuleApplicationLayer & {
    readonly owner: ModuleClass;
  })[];
}

export interface RuntimeServices {
  get<I, S>(token: Context.Key<I, S>): S;
  get<T>(token: Token<T>): T;
  getFor<I, S>(owner: ModuleClass, token: Context.Key<I, S>): S;
  getFor<T>(owner: ModuleClass, token: Token<T>): T;
  close(): Promise<void>;
  closeEffect?(): Effect.Effect<void, unknown>;
  contextFor?(owner: ModuleClass): Context.Context<never>;
}

export interface RuntimeResources {
  open(definition: ModuleDefinition): Promise<RuntimeServices>;
  openEffect?(
    definition: ModuleDefinition,
    scope?: Scope.Closeable,
  ): Effect.Effect<RuntimeServices, unknown>;
}

export interface ModuleComposer {
  compose(
    root: ModuleClass,
    metadata: MetadataReader,
    rootConfiguration?: readonly unknown[],
    defaultProviders?: readonly Provider[],
  ): ModuleDefinition;
}

export interface ModuleRuntime {
  readonly composer: ModuleComposer;
  readonly resources: RuntimeResources;
  readonly lifecycle: LifecycleRunner;
}

export type ModuleCoordinator = ModuleRuntime;
export type { MetadataReader, MetadataRegistry } from "../services/metadata-registry.js";
