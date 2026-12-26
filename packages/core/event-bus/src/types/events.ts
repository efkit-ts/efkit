import type {
  LifecycleContext,
  LifecycleStage,
  ServiceClass,
  InvocationResult,
  ModuleClass,
} from "@efkit/core/contracts";
import type * as Cause from "effect/Cause";
import type * as Duration from "effect/Duration";
import type { EventPattern } from "../events/event-pattern.js";
import type { CloudEvent } from "./cloudevent.js";

export type EventKey = Function | symbol;

export type EventPredicate = (value: unknown) => boolean;

export interface EventOrder {
  readonly prepend?: boolean;
  readonly priority?: number;
}

export interface EventOptions extends EventOrder {
  /** Execution budget for the handler's middleware and work; a caller may shorten it, never extend it. */
  readonly timeout?: Duration.Input;
}

/** What `@On` declares once for a handler: how a dispatch selects it and how it runs. */
export interface EventDeclaration {
  /** A unique identity for the declared event; its description is the declared name. */
  readonly key: EventKey;
  /** How a dispatched value selects the handler. */
  readonly matcher: EventMatcher;
  /** Where the handler sorts among those of one event. */
  readonly order: EventOrder;
  /** The handler's execution budget in milliseconds; absent without `timeout`. */
  readonly timeout?: number | undefined;
}

export type EventMatcher =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "pattern"; readonly pattern: EventPattern };

export interface EventParams {
  readonly [name: string]: string | undefined;
}

/** Who an event acts for: the stage that authenticates writes it on the context. */
export interface EventActor {
  readonly id: string;
  readonly displayname?: string | undefined;
}

export interface EventDispatchOptions {
  /** The CloudEvent this dispatch executes when it was received; the context's `event` keeps its identity. */
  readonly event?: CloudEvent | undefined;
  readonly source?: string;
  readonly correlationId?: string | undefined;
  readonly causationId?: string | undefined;
  readonly module?: ModuleClass | undefined;
  /** Execution budget for this dispatch: it may shorten an inherited deadline, never extend it. */
  readonly timeout?: Duration.Input;
}

export interface EventContext<E = object, P = unknown> extends LifecycleContext {
  readonly input: E;
  /** The CloudEvent this dispatch executes; its `data` is the current `input`. */
  readonly event: CloudEvent<E> & {
    readonly subject: string;
    /** Always set on a dispatched event: the chain's id, which is the event's own `id` when it starts one. */
    readonly correlationid: string;
  };
  /** The module the dispatch belongs to, when the caller named one. */
  readonly module?: ModuleClass | undefined;
  /** Pattern parameters when routed through a pattern declaration. */
  readonly params?: EventParams;
  payload?: P;
  /** The actor the stage that authenticates stored, as the validate stage stores `payload`. */
  actor?: EventActor | undefined;
}

export interface EventHandler<E = object, R = unknown> {
  handle(context: E extends EventContext<unknown> ? E : EventContext<E>): InvocationResult<R>;
}

export interface EventErrorContext<E = unknown> extends EventContext<E> {
  readonly cause: Cause.Cause<unknown>;
  readonly step: string;
}

export interface ErrorDispatchOptions extends EventDispatchOptions {
  readonly source: string;
  readonly step: string;
  /** Routing name for the reported failure (e.g. "error:http.400"); defaults by error identity. */
}

export type HandlerClass = ServiceClass<EventHandler<never>>;
export type MiddlewareClass = ServiceClass<object>;

export interface MiddlewareRegistration {
  readonly middleware: MiddlewareClass;
  readonly scope: "local" | "global";
  readonly parameters?: unknown;
  readonly id?: string;
  readonly replace?: boolean;
}

/** Error matcher metadata: a plain predicate over the reported failure. */
export interface ErrorMatch {
  matches: (input: unknown) => boolean;
}

export interface EventLifecycle {
  readonly before: readonly string[];
  readonly after: readonly string[];
}

export interface Route<C extends EventContext<unknown> = EventContext<unknown>> {
  readonly handler: { handle(context: C): InvocationResult<unknown> };
  readonly owner?: ModuleClass;
  /** The handler's execution budget in milliseconds, from `@On(event, { timeout })`. */
  readonly timeout?: number;
  readonly before: readonly LifecycleStage<C>[];
  readonly after: readonly LifecycleStage<C>[];
}

export interface StageMethod extends EventOrder {
  readonly middleware: MiddlewareClass;
  readonly stage: string;
  readonly lifecycle: EventLifecycle;
  readonly method: PropertyKey;
  readonly parameters?: unknown;
}

export interface RouteDefinition {
  readonly event: EventKey;
  readonly matcher: EventMatcher | undefined;
  readonly handler: HandlerClass;
  readonly owner?: ModuleClass;
  readonly order?: EventOrder;
  readonly timeout?: number;
  readonly before: readonly { readonly name: string; readonly methods: readonly StageMethod[] }[];
  readonly after: readonly { readonly name: string; readonly methods: readonly StageMethod[] }[];
}

export interface ErrorRouteDefinition {
  readonly handler: HandlerClass;
  readonly matches: EventPredicate;
}

/** Error routes by owning module: each owner's handlers in priority order. */
export type ErrorRoutes = ReadonlyMap<ModuleClass, ReadonlyMap<HandlerClass, ErrorRouteDefinition>>;
