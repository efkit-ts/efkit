import type {
  LifecycleContext,
  LifecycleStage,
  ServiceClass,
  InvocationResult,
  ModuleClass,
} from "@effex/core/contracts";

export type EventKey = Function | symbol;

export type EventPredicate = (value: unknown) => boolean;

export type EventMatcher =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "eventName"; readonly eventName: string }
  | { readonly kind: "predicate"; readonly predicate: EventPredicate };

export interface EventMetadata {
  readonly invocationId: string;
  readonly correlationId?: string | undefined;
  readonly causationId?: string | undefined;
  readonly timestamp: number;
  readonly source: string | undefined;
  readonly eventName: string;
  readonly module: ModuleClass | undefined;
}

export interface EventDispatchOptions {
  readonly source?: string;
  readonly correlationId?: string | undefined;
  readonly causationId?: string | undefined;
  readonly module?: ModuleClass | undefined;
}

export interface EventContext<E = object, P = unknown> extends LifecycleContext {
  readonly input: E;
  readonly metadata: EventMetadata;
  payload?: P;
}

export interface EventHandler<E = object, R = unknown> {
  handle(context: E extends EventContext<unknown> ? E : EventContext<E>): InvocationResult<R>;
}

export type EventMiddleware = object;
export type HandlerClass = ServiceClass<EventHandler<never>>;
export type MiddlewareClass = ServiceClass<object>;

export interface MiddlewareOptions {
  readonly scope?: "local" | "global";
}

export interface MiddlewareRegistration {
  readonly middleware: MiddlewareClass;
  readonly scope: "local" | "global";
  readonly parameters?: unknown;
}

export type MiddlewareParameters<M extends object> = {
  [K in keyof M]: M[K] extends (...args: infer A) => unknown
    ? A extends [unknown, ...infer Rest]
      ? Rest[0]
      : never
    : never;
}[keyof M];

export type UnparameterizedMiddleware<C extends MiddlewareClass> =
  Exclude<MiddlewareParameters<InstanceType<C>>, undefined> extends never ? C : never;

export interface EventLifecycle {
  readonly before: readonly string[];
  readonly after: readonly string[];
  readonly scope?: "handlers";
}

export interface EventLifecycles {
  readonly fallback: EventLifecycle;
  readonly handlers: ReadonlyMap<HandlerClass, EventLifecycle>;
  readonly stageNames: ReadonlySet<string>;
}

export interface EventModuleOptions {
  readonly lifecycle?: EventLifecycle;
  readonly handlers?: readonly HandlerClass[];
}

export interface Route {
  readonly handler: EventHandler<unknown>;
  readonly handlerName?: string;
  readonly before: readonly LifecycleStage<EventContext<unknown>>[];
  readonly after: readonly LifecycleStage<EventContext<unknown>>[];
}

export interface StageMethod {
  readonly middleware: MiddlewareClass;
  readonly stage: string;
  readonly method: PropertyKey;
  readonly parameters?: unknown;
}

export interface RouteDefinition {
  readonly event: EventKey;
  readonly matcher: EventMatcher | undefined;
  readonly handler: HandlerClass;
  readonly before: readonly { readonly name: string; readonly methods: readonly StageMethod[] }[];
  readonly after: readonly { readonly name: string; readonly methods: readonly StageMethod[] }[];
}
