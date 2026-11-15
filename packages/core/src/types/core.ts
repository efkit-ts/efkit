import type { LifecycleStore } from "../services/lifecycle-store.js";
import type { MetadataReader, MetadataRegistry } from "../services/metadata-registry.js";
import type { LifecycleRunner } from "../services/lifecycle-runner.js";
import type { Awaitable, Class, ServiceClass, TypedToken } from "@effex/utils";
import type { Effect, Scope } from "effect";

export type { Awaitable, Class, ServiceClass } from "@effex/utils";

export type InjectionToken<T> = TypedToken<T>;
export type Token<T = unknown> = Class<T> | InjectionToken<T>;

interface ProviderLifecycle<T> {
  dispose?(value: T): Awaitable<void | Effect.Effect<void, unknown>>;
}

export type ClassProvider<T = unknown> = ProviderLifecycle<T> & {
  readonly token: Token<T>;
  readonly useValue?: never;
  readonly useFactory?: never;
  readonly useEffect?: never;
} & (
    | { readonly useClass: ServiceClass<T>; readonly service?: never }
    | {
        /** @deprecated Use useClass instead. */
        readonly service: ServiceClass<T>;
        readonly useClass?: never;
      }
  );

export interface ValueProvider<T = unknown> {
  readonly token: Token<T>;
  readonly useValue: T;
  readonly service?: never;
  readonly useClass?: never;
  readonly useFactory?: never;
  readonly useEffect?: never;
  readonly dispose?: never;
}

export interface FactoryProvider<T = unknown> extends ProviderLifecycle<T> {
  readonly token: Token<T>;
  readonly inject?: readonly Token[];
  readonly useFactory: (...dependencies: never[]) => Awaitable<T>;
  readonly service?: never;
  readonly useClass?: never;
  readonly useValue?: never;
  readonly useEffect?: never;
}

export interface EffectProvider<T = unknown> extends ProviderLifecycle<T> {
  readonly token: Token<T>;
  readonly inject?: readonly Token[];
  readonly useEffect: (...dependencies: never[]) => Effect.Effect<T, unknown, Scope.Scope>;
  readonly service?: never;
  readonly useClass?: never;
  readonly useValue?: never;
  readonly useFactory?: never;
}

export type Provider<T = unknown> =
  | ClassProvider<T>
  | ValueProvider<T>
  | FactoryProvider<T>
  | EffectProvider<T>;

export interface ModuleContribution {
  readonly provide?: readonly Provider[];
  readonly services?: readonly ServiceClass[];
  readonly ownedProviders?: readonly { readonly owner: ModuleClass; readonly provider: Provider }[];
  readonly ownedServices?: readonly {
    readonly owner: ModuleClass;
    readonly service: ServiceClass;
  }[];
  readonly grants?: readonly { readonly owner: ModuleClass; readonly token: Token }[];
}

export type ModuleClass = ServiceClass & {
  configure?(options: readonly unknown[], graph: ModuleGraph): ModuleContribution;
};

export interface ModuleOptionsDefinition {
  readonly deps?: readonly ModuleClass[] | (() => readonly ModuleClass[]);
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

export type ModuleOptions<M> = M extends {
  configure(options: readonly (infer O)[], graph: ModuleGraph): ModuleContribution;
}
  ? undefined extends O
    ? [options?: O]
    : [options: O]
  : [];

export type ModuleConfiguration<M> = M extends {
  configure(options: readonly (infer O)[], graph: ModuleGraph): ModuleContribution;
}
  ? O
  : never;

export interface LifecycleContext {
  readonly store: LifecycleStore;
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

export interface ApplicationContext extends LifecycleContext {
  readonly config: Readonly<Record<string, unknown>>;
  get<T>(token: Token<T>): T;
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
}

export interface RuntimeServices {
  get<T>(token: Token<T>): T;
  getFor<T>(owner: ModuleClass, token: Token<T>): T;
  close(): Promise<void>;
}

export interface RuntimeResources {
  open(definition: ModuleDefinition): Promise<RuntimeServices>;
  openEffect?(definition: ModuleDefinition): Effect.Effect<RuntimeServices, unknown>;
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

export type { MetadataReader, MetadataRegistry };
