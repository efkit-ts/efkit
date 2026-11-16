import type {
  LifecycleContext,
  LifecycleStage,
  ServiceClass,
  InvocationResult,
} from "@effex/core/contracts";

export type EventKey = Function | symbol;

export interface EventContext<E extends object = object> extends LifecycleContext {
  readonly event: E;
}

export interface EventHandler<E extends object = object> {
  handle(context: E extends EventContext ? E : EventContext<E>): InvocationResult<unknown>;
}

export type EventMiddleware = object;
export type HandlerClass = ServiceClass<EventHandler>;
export type MiddlewareClass = ServiceClass<object>;

export interface MiddlewareOptions {
  readonly scope?: "local" | "global";
}

export interface MiddlewareRegistration {
  readonly middleware: MiddlewareClass;
  readonly scope: "local" | "global";
}

export interface EventLifecycle {
  readonly before: readonly string[];
  readonly after: readonly string[];
}

export interface EventModuleOptions {
  readonly lifecycle?: EventLifecycle;
  readonly handlers?: readonly HandlerClass[];
}

export interface Route {
  readonly handler: EventHandler;
  readonly before: readonly LifecycleStage<EventContext>[];
  readonly after: readonly LifecycleStage<EventContext>[];
}

export interface StageMethod {
  readonly middleware: MiddlewareClass;
  readonly stage: string;
  readonly method: PropertyKey;
}

export interface RouteDefinition {
  readonly event: EventKey;
  readonly handler: HandlerClass;
  readonly before: readonly { readonly name: string; readonly methods: readonly StageMethod[] }[];
  readonly after: readonly { readonly name: string; readonly methods: readonly StageMethod[] }[];
}
