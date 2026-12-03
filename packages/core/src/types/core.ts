import type { Awaitable, Class, ServiceClass, TypedToken } from "@effex/utils";
import type { Context, Effect, Layer, Scope } from "effect";
import type { LifecycleRunner } from "../services/lifecycle-runner.js";
import type { LifecycleStore } from "../services/lifecycle-store.js";
import type { LoggingService } from "../services/logging-service.js";
import type { MetadataReader } from "../services/metadata-registry.js";
import type { InvocationResult } from "./invocation.js";

export type { Awaitable, Class, ServiceClass } from "@effex/utils";

export type InjectionToken<T> = TypedToken<T>;
export type Token<T = unknown> = Class<T> | InjectionToken<T> | Context.Key<unknown, T>;
export type Injected<T> =
  T extends Context.Key<unknown, infer S>
    ? S
    : T extends Class<infer S>
      ? S
      : T extends InjectionToken<infer S>
        ? S
        : never;
export type ModuleFactoryArguments<Deps extends readonly Token[]> = {
  [K in keyof Deps]: Injected<Deps[K]>;
};
export type ModuleFactoryInject<Deps extends readonly Token[]> = Deps extends readonly []
  ? [inject?: Deps]
  : [inject: Deps];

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

/** A logger Layer built in its owner's scope and installed before ordinary providers acquire. */
export interface LoggerInstall {
  readonly inject?: readonly Token[];
  readonly useFactory: (...dependencies: never[]) => Layer.Layer<never, unknown, unknown>;
}

export interface ConfigurableModule<Options = unknown> extends ServiceClass {
  configure(...values: never[]): ConfiguredModule<ModuleClass, Options>;
}

export type ModuleClass = ServiceClass;

export interface ConfiguredModule<M extends ModuleClass = ModuleClass, Options = unknown> {
  readonly module: M;
  readonly factory: (...values: never[]) => Options;
  readonly inject?: readonly Token[];
}

export interface ModuleOptionsDefinition {
  readonly deps?: readonly ModuleClass[] | (() => readonly ModuleClass[]);
  readonly visibility?: "global" | undefined;
}

export interface ModuleVisibility {
  readonly shared?: boolean;
  readonly global?: boolean;
}

export interface ModuleConfig<Options = unknown> {
  readonly registrations: readonly (ModuleUse<Options> & {
    /** `root` for options the bootstrap caller passed to the root module. */
    readonly source: "import" | "root";
  })[];
}

export interface ModuleRegistration {
  readonly module: ModuleClass;
  readonly options?: unknown;
  readonly visibility?: ModuleVisibility;
}

/** One `@UseModule(...)` of a module: who used it, and with which options. */
export interface ModuleUse<Options = unknown> extends ModuleRegistration {
  readonly owner: ModuleClass;
  readonly options?: Options;
  /** The options require DI and were not evaluated during inspection. */
  readonly deferred?: true;
}

export interface ModuleGraph {
  readonly root: ModuleClass;
  readonly modules: readonly ModuleClass[];
  readonly uses: readonly ModuleUse[];
  readonly metadata: MetadataReader;
  readonly visible: ReadonlyMap<ModuleClass, ReadonlySet<ModuleClass>>;
}

export type ModuleOptions<M> = M extends { configure(...values: never[]): ConfiguredModule }
  ? undefined extends ModuleConfiguration<M>
    ? [options?: ModuleConfiguration<M>]
    : [options: ModuleConfiguration<M>]
  : [];

export type ModuleConfiguration<M> = M extends {
  configure(...values: never[]): ConfiguredModule<ModuleClass, infer O>;
}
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

interface ModuleLayers<Options> {
  /** Binds `service` or `provider` in the scope of `use.owner` and hands it to this module. */
  useLayer<T>(service: ServiceClass<T>, use: ModuleUse<Options>): void;
  useLayer<T>(provider: Provider<T>, use: ModuleUse<Options>): void;
  useLayer<O, E, R>(layer: Layer.Layer<O, E, R>): void;
  useLayer<I, T>(token: Context.Key<I, T>, value: NoInfer<T>): void;
  useLayer<S extends Context.Key<unknown, unknown>>(
    provider: { readonly token: S } & NoInfer<Provider<S["Service"]>>,
  ): void;
  useLayer<T>(token: Token<T>, value: NoInfer<T>): void;
  useLayer<T>(service: ServiceClass<T>): void;
  useLayer<T>(provider: Provider<T>): void;
}

/**
 * What a module knows about itself in a lifecycle hook. `useLayer` is valid only during init.
 * `registrations` is a transitional alias of `uses` for hooks still written as `(config, context)`.
 */
export interface ModuleContext<Options = unknown>
  extends ModuleConfig<Options>, ModuleLayers<Options> {
  readonly module: ModuleClass;
  /** One entry per `@UseModule(...)` of this module, plus root options from bootstrap. */
  readonly uses: ModuleConfig<Options>["registrations"];
  /** Logs annotated with this module. */
  readonly logger: LoggingService;
  /** Resolves as this module. */
  get<I, S>(token: Context.Key<I, S>): S;
  get<T>(token: Token<T>): T;
}

/**
 * The application's side of a lifecycle hook. `get` and `useLayer` are transitional for hooks
 * still written as `(config, context)`; migrated modules use the module context for both.
 */
export interface ApplicationHookContext extends ApplicationContext {
  /** The application's copy of decorator declarations, taken when the application was created. */
  readonly metadata: MetadataReader;
  /** The application's root module. */
  readonly root: ModuleClass;
  useLayer<T>(service: ServiceClass<T>, use: ModuleUse): void;
  useLayer<T>(provider: Provider<T>, use: ModuleUse): void;
  useLayer<O, E, R>(layer: Layer.Layer<O, E, R>): void;
  useLayer<I, T>(token: Context.Key<I, T>, value: NoInfer<T>): void;
  useLayer<S extends Context.Key<unknown, unknown>>(
    provider: { readonly token: S } & NoInfer<Provider<S["Service"]>>,
  ): void;
  useLayer<T>(token: Token<T>, value: NoInfer<T>): void;
  useLayer<T>(service: ServiceClass<T>): void;
  useLayer<T>(provider: Provider<T>): void;
}

export interface ModuleLifecycle<Options = unknown> {
  onStartupInit?(
    module: ModuleContext<Options>,
    app: ApplicationHookContext,
  ): InvocationResult<void>;
  onStartupStart?(
    module: ModuleContext<Options>,
    app: ApplicationHookContext,
  ): InvocationResult<void>;
  onStartupReady?(
    module: ModuleContext<Options>,
    app: ApplicationHookContext,
  ): InvocationResult<void>;
  /** Runs once, after every module is ready, under the `application` lifecycle's `execute` stage. */
  onApplicationExecute?(
    module: ModuleContext<Options>,
    app: ApplicationHookContext,
  ): InvocationResult<void>;
  onShutdownStop?(
    module: ModuleContext<Options>,
    app: ApplicationHookContext,
  ): InvocationResult<void>;
  onShutdownDrain?(
    module: ModuleContext<Options>,
    app: ApplicationHookContext,
  ): InvocationResult<void>;
  onShutdownDispose?(): InvocationResult<void>;
}

export interface InjectionDefinition {
  readonly dependencies: () => readonly Token[];
  readonly construct?: (dependencies: readonly unknown[]) => unknown;
}

/** Compiled fact: the class services a class reads through `serviceKey`. */
export interface ServiceDependencyDefinition {
  readonly dependencies: () => readonly Token[];
}

export interface ProviderPlan {
  readonly provider: Provider;
  readonly owners?: ReadonlySet<ModuleClass>;
  readonly receivers?: ReadonlySet<ModuleClass>;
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
  readonly loggerInstalls?: readonly (LoggerInstall & { readonly owner: ModuleClass })[];
}

export interface RuntimeServices {
  get<I, S>(token: Context.Key<I, S>): S;
  get<T>(token: Token<T>): T;
  getFor<I, S>(owner: ModuleClass, token: Context.Key<I, S>): S;
  getFor<T>(owner: ModuleClass, token: Token<T>): T;
  close(): Promise<void>;
  closeEffect?(): Effect.Effect<void, unknown>;
  contextFor?(owner: ModuleClass): Context.Context<never>;
  projectContext?(owner: ModuleClass, context: Context.Context<never>): Context.Context<never>;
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
