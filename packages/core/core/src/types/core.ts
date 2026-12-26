import type { Awaitable, Class, ServiceClass, TypedToken } from "@efkit/utils";
import type * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import type { ClassifiedInput } from "../runtime/classify-input.js";
import type { LifecycleRunner } from "../services/lifecycle-runner.js";
import type { LifecycleStore } from "../services/lifecycle-store.js";
import type { LoggingService } from "../services/logging-service.js";
import type { MetadataReader } from "../services/metadata-registry.js";
import type {
  ApplicationHostConfig,
  ApplicationModuleSettings,
  ApplicationSettings,
} from "./configuration.js";
import type { InvocationResult } from "./invocation.js";
import type { LazyOptions } from "./lazy-options.js";

export type { Awaitable, Class, ServiceClass } from "@efkit/utils";

export type InjectionToken<T> = TypedToken<T>;
/**
 * A class, typed symbol, or Effect key that identifies a registered value.
 *
 * @typeParam T - The value type returned when the token is resolved.
 */
export type Token<T = unknown> = Class<T> | InjectionToken<T> | Context.Key<unknown, T>;

interface ProviderLifecycle<T> {
  dispose?(value: T): InvocationResult<void>;
}
interface ProviderRegistration {
  readonly replace?: boolean;
}

/** A sync or async generator core runs; each value it yields is read before the generator continues. */
export type LazyGenerator<T> = () =>
  | Generator<unknown, T, unknown>
  | AsyncGenerator<unknown, T, unknown>;

export type ProviderLifetime = "singleton" | "request" | "transient";

export interface UseProvider<T = unknown> extends ProviderLifecycle<T>, ProviderRegistration {
  readonly token: Token<T>;
  /** A value, a class constructed without arguments, or a generator that reads what it needs. */
  readonly use: T | ServiceClass<T> | LazyGenerator<T>;
  /** How long a class or factory value lives; the default is `singleton`. */
  readonly lifetime?: ProviderLifetime;
}

export interface LayerProvider extends ProviderRegistration {
  readonly token: Token<Context.Context<never>>;
  readonly useLayer: Layer.Layer<never, unknown, unknown>;
}

export type Provider<T = unknown> = UseProvider<T> | LayerProvider;

/** A logger Layer built in its owner's scope and installed before ordinary providers acquire. */
export interface LoggerInstall {
  readonly layer: LazyGenerator<Layer.Layer<never, unknown, unknown>>;
}

export interface ConfigurableModule<Options = unknown> extends ServiceClass {
  configure(...values: never[]): ConfiguredModule<ModuleClass, Options>;
}

export type ModuleClass = ServiceClass;

export interface ConfiguredModule<M extends ModuleClass = ModuleClass, Options = unknown> {
  readonly module: M;
  readonly options: LazyOptions<Options>;
}

export interface ModuleOptionsDefinition {
  readonly deps?: readonly ModuleClass[] | (() => readonly ModuleClass[]);
  readonly visibility?: "global" | undefined;
  /** Admits only the application root as an importer; bootstrap rejects any other one. */
  readonly rootOnly?: boolean;
  /** Admits one non-shared use per importing module; a second sibling use fails composition. */
  readonly unique?: boolean;
  /** Together name the module's settings: `@<namespace>/<name>`, or just `name` under `efkit`. */
  readonly namespace?: string;
  readonly name?: string;
}

/** What an import does for the importer's descendants; application-wide visibility is a class declaration. */
export interface ModuleVisibility {
  /** The imported module stays visible along every path below the importer. */
  readonly shared?: boolean;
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

/**
 * One `@UseModule(...)` of a module: who used it, and with which options.
 *
 * @typeParam Options - The configuration value supplied for this registration.
 */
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
  /** Host settings; a module reads its own settings through the keyed readers. */
  readonly config: ApplicationHostConfig;
  /**
   * Read a service by its Effect key.
   *
   * @typeParam I - The identifier type that distinguishes the service in the Effect context.
   * @typeParam S - The type of the service value returned by the lookup.
   */
  get<I, S>(token: Context.Key<I, S>): S;
  /**
   * Read the value registered for a token.
   *
   * @typeParam T - The value type carried by the token and returned by the lookup.
   */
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
 *
 * @typeParam Options - The option type shared by the module's registrations.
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
  /** Whether the application supplied this module's own settings. */
  hasModuleSetting(key: keyof ApplicationModuleSettings): boolean;
  /** This module's own application settings; throws when they were not supplied. */
  getModuleSetting<K extends keyof ApplicationModuleSettings>(key: K): ApplicationModuleSettings[K];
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

/** Compiled fact: the class services a class reads through `serviceKey`. */
export interface ServiceDependencyDefinition {
  readonly dependencies: () => readonly Token[];
}

export interface ProviderPlan {
  readonly provider: Provider;
  /** How `use` was classified; absent for a Layer provider. */
  readonly input?: ClassifiedInput;
  readonly owners?: ReadonlySet<ModuleClass>;
  readonly receivers?: ReadonlySet<ModuleClass>;
  readonly dependencies: readonly Token[];
  readonly construct?: (dependencies: readonly unknown[]) => unknown;
  readonly module: boolean;
  readonly lifetime: ProviderLifetime;
  /** `serviceKey` tokens that no method decorator also binds: a class reads them lazily. */
  readonly lazy?: ReadonlySet<Token>;
}

export interface ModuleDefinition {
  readonly graph: ModuleGraph;
  readonly providers: readonly ProviderPlan[];
  readonly applicationConfig?: ApplicationSettings;
  readonly configuration?: ReadonlyMap<ModuleClass, readonly unknown[]>;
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
