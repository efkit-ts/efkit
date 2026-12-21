import type { ModuleUse } from "@efkit/core/contracts";
import type { EventLifecycle, HandlerClass, MiddlewareClass } from "@efkit/event-bus";

export type {
  ErrorRouteDefinition,
  EventContext,
  EventDeclaration,
  EventDispatchOptions,
  EventKey,
  EventLifecycle,
  HandlerClass,
  MiddlewareClass,
  MiddlewareRegistration,
  RouteDefinition,
  StageMethod,
} from "@efkit/event-bus";

export interface ErrorHandlerOptions {
  /** The error handlers, in priority order: the first whose `@OnError` matches handles the failure. */
  readonly errorHandlers?: readonly HandlerClass[];
}

export type MiddlewareOptions = {
  /** Module middleware applies to the handlers of that module only. */
  readonly scope?: "local";
} & (
  | { readonly id?: string; readonly replace?: false }
  | { readonly id: string; readonly replace: true }
);

export type MiddlewareParameters<M extends object> = {
  [K in keyof M]: M[K] extends (...args: infer A) => unknown
    ? A extends [unknown, ...infer Rest]
      ? Rest[0]
      : never
    : never;
}[keyof M];

export type UnparameterizedMiddleware<C extends MiddlewareClass> =
  Exclude<MiddlewareParameters<InstanceType<C>>, undefined> extends never ? C : never;

export interface EventLifecycles {
  readonly fallback: EventLifecycle;
  readonly handlers: ReadonlyMap<HandlerClass, EventLifecycle>;
  readonly declarations: ReadonlySet<EventLifecycle>;
}

export type MiddlewareEntry =
  | MiddlewareClass
  | ({ readonly middleware: MiddlewareClass; readonly parameters?: unknown } & MiddlewareOptions);

/** One entry of the app-wide `events.middleware` list: a class, or a class with parameters and a replaceable id. */
export type AppMiddlewareEntry =
  | MiddlewareClass
  | {
      readonly middleware: MiddlewareClass;
      readonly parameters?: unknown;
      readonly id?: string;
    };

export interface EventModuleOptions extends ErrorHandlerOptions {
  readonly lifecycle?: EventLifecycle;
  readonly handlers?: readonly HandlerClass[];
  /** Middleware the importing module declares for its own handlers. */
  readonly middleware?: readonly MiddlewareEntry[];
}

/** One `@UseModule(EventModule...)`: the module that used EventModule and its options. */
export type EventUse = ModuleUse<EventModuleOptions>;
