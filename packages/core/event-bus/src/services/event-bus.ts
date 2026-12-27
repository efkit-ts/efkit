import type {
  LifecycleStore,
  ModuleClass,
  ModuleEffectContext,
  OperationScope,
} from "@efkit/core/contracts";
import { LifecycleRunner } from "@efkit/core/contracts";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type {
  EventContext,
  EventOrder,
  ErrorDispatchOptions,
  EventDispatchOptions,
  EventKey,
  EventMatcher,
  HandlerClass,
  Route,
} from "../types/events.js";
import type {
  Action,
  BoundRoute,
  Candidate,
  ContextInherit,
  DispatchRoute,
  ErrorPlans,
  Prepared,
  Select,
} from "./event-bus-types.js";
import { eventName } from "../events/event-name.js";
import { matchesEvent } from "../events/matches-event.js";
import { eventContext } from "./event-bus-context.js";
import { EventRouteRuntime } from "./event-bus-route.js";
import { eventSelection } from "./event-bus-selection.js";

const handlingError = Context.Reference<boolean>("efkit/events/handlingError", {
  defaultValue: () => false,
});

function earliest(first: number | undefined, second: number | undefined) {
  if (first === undefined) {
    return second;
  }
  return second === undefined ? first : Math.min(first, second);
}

export class EventBus {
  readonly #routeRuntime: EventRouteRuntime;
  readonly #definitions: ReadonlyMap<EventKey, BoundRoute>;
  private readonly routes: ReadonlyMap<EventKey, Action>;
  private readonly matchers: ReadonlyMap<HandlerClass, Candidate>;
  readonly #groups = new WeakMap<readonly HandlerClass[], Select>();
  readonly #byKey = new Map<EventKey, Prepared>();
  readonly #all: Select;
  readonly #errorGroups = new Map<ModuleClass, Select>();
  readonly #owners = new WeakMap<Action, ModuleClass>();
  #closed = false;

  constructor(
    routes: ReadonlyMap<EventKey, Route>,
    runner: LifecycleRunner,
    private readonly module?: ModuleClass,
    matchers: ReadonlyMap<
      HandlerClass,
      { readonly event: EventKey; readonly matcher: EventMatcher | undefined } & EventOrder
    > = new Map(),
    groups: readonly (readonly HandlerClass[])[] = [],
    private readonly errors?: ErrorPlans,
    operations?: OperationScope,
    contexts?: ModuleEffectContext,
    private readonly timeout?: number,
  ) {
    this.#routeRuntime = new EventRouteRuntime(runner, contexts, operations, () => this.#closed);
    this.#definitions = new Map(
      [...routes].map(([event, { handler, ...route }]) => {
        const timeout = earliest(route.timeout, this.timeout);
        return [
          event,
          {
            ...route,
            ...(timeout === undefined ? {} : { timeout }),
            handle: handler.handle.bind(handler),
          },
        ];
      }),
    );
    this.routes = new Map(
      [...this.#definitions].map(([event, route]) => {
        const name = eventName(event);
        const compiled: DispatchRoute = {
          name,
          execute: this.#routeRuntime.compile(name, route),
          timeout: route.timeout,
          owner: route.owner,
        };
        const action = this.#routeRuntime.bind(event, compiled);
        if (route.owner) {
          this.#owners.set(action, route.owner);
        }
        this.#byKey.set(event, { action, declared: event, child: () => compiled });
        return [event, action];
      }),
    );
    const allMatchers: Candidate[] = [];
    this.matchers = new Map(
      [...matchers].map(([handler, { event, matcher, ...order }]) => {
        const prepared =
          this.#byKey.get(event) ??
          ((prepared) => {
            this.#byKey.set(event, prepared);
            return prepared;
          })({
            action: this.#routeRuntime.bind(event),
            declared: event,
            child: () => undefined,
          });
        const candidate: Candidate = {
          ...order,
          action: prepared.action,
          // Transport-seam identities (symbol keys) match by identity alone;
          // routed declarations always carry a text or pattern matcher.
          matches: matcher
            ? matchesEvent(matcher)
            : (value) => typeof event === "symbol" && value === event,
          ...(matcher?.kind === "text" ? { text: matcher.text } : {}),
          ...(matcher?.kind === "pattern" ? { pattern: matcher.pattern } : {}),
          ...(matcher ? {} : { event }),
          prepared,
        };
        if (matcher) {
          allMatchers.push(candidate);
        }
        return [handler, candidate];
      }),
    );
    this.#all = eventSelection.prepareGroup(allMatchers);
    for (const [owner, routes] of errors?.routes ?? []) {
      // The first handler, in `errorHandlers` order, whose matcher accepts the failure runs.
      const ordered = routes.map(({ handler, matches }) => {
        const action = this.#routeRuntime.bind(handler.constructor, {
          name: handler.constructor.name,
          execute: runner.compile({
            name: `error:${handler.constructor.name}`,
            stages: [
              {
                name: "handle",
                captureResult: true,
                hooks: [handler.handle.bind(handler)],
              },
            ],
          }),
          // An error handler runs after the failed context unwound, in its own module's context.
          owner,
        });
        const prepared: Prepared = {
          action,
          declared: handler.constructor,
          child: () => undefined,
        };
        return { matches, prepared, action };
      });
      this.#errorGroups.set(
        owner,
        (input) => ordered.find((entry) => entry.matches(input))?.prepared,
      );
    }
    for (const group of groups) {
      if (Object.isFrozen(group)) {
        this.#groups.set(group, eventSelection.prepareGroup(this.#resolveCandidates(group)));
      }
    }
  }

  /** The module that registered `handler`, or undefined when it is not registered. */
  ownerOf(handler: HandlerClass): ModuleClass | undefined {
    const candidate = this.matchers.get(handler);
    return candidate && this.#owners.get(candidate.action);
  }

  get handlerCount(): number {
    return this.routes.size;
  }

  dispatch(event: unknown, options?: EventDispatchOptions): Promise<unknown> {
    return Effect.runPromise(this.dispatchEffect(event, options));
  }

  dispatchEffect(event: unknown, options?: EventDispatchOptions): Effect.Effect<unknown, unknown> {
    const source = options?.source ?? "events";
    return Effect.suspend(() => {
      let owner = options?.module ?? this.errors?.root;
      let step = "event.filter";
      const execution = this.#dispatchSelected<EventContext<unknown>>(
        () => {
          const prepared = this.#select(event);
          owner = this.#owners.get(prepared.action) ?? owner;
          step = "event.dispatch";
          return prepared;
        },
        (store) => ({ input: event, store, result: undefined }),
        { ...options, module: options?.module ?? this.module },
      );
      return this.#errorGroups.size
        ? Effect.catchCause(execution, (cause) =>
            this.reportError(cause, {
              ...options,
              source,
              step,
              ...(owner ? { module: owner } : {}),
            }),
          )
        : execution;
    });
  }

  /** A module's own list or the root fallback handles a failure of `module`. */
  hasErrorHandlers(module = this.errors?.root): boolean {
    const root = this.errors?.root;
    return (
      (module !== undefined && this.#errorGroups.has(module)) ||
      (root !== undefined && this.#errorGroups.has(root))
    );
  }

  dispatchError(
    cause: Cause.Cause<unknown>,
    options: ErrorDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    const module = options.module ?? this.errors?.root;
    const root = this.errors?.root;
    const local = module && this.#errorGroups.get(module);
    const fallback = root && module !== root ? this.#errorGroups.get(root) : undefined;
    // The failing module's list is tried first; its misses go to the root's.
    const select =
      local && fallback ? (input: unknown) => local(input) ?? fallback(input) : local || fallback;
    if (!select || Cause.hasInterruptsOnly(cause) || this.#closed) {
      return Effect.void;
    }
    return Effect.withFiber((fiber) => {
      if (fiber.getRef(handlingError)) {
        return Effect.void;
      }
      const input = Cause.squash(cause);
      return Effect.flatMap(
        Effect.sync(() => select(input)),
        (prepared) =>
          prepared
            ? prepared.action(
                (store) => ({ input, cause, step: options.step, store, result: undefined }),
                { ...options, module },
              )
            : Effect.void,
      ).pipe(
        Effect.provideService(handlingError, true),
        Effect.catchCause((secondary) => Effect.failCause(Cause.combine(cause, secondary))),
      );
    });
  }

  reportError(
    cause: Cause.Cause<unknown>,
    options: ErrorDispatchOptions,
  ): Effect.Effect<never, unknown> {
    return Effect.andThen(this.dispatchError(cause, options), Effect.failCause(cause));
  }

  dispatchMessageContextEffect<C extends EventContext<unknown>>(
    value: unknown,
    handlers: readonly HandlerClass[],
    context: (store: LifecycleStore) => Omit<C, "event" | "module">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    return this.#dispatchSelected<C>(() => this.#select(value, handlers), context, options);
  }

  /**
   * Dispatch a handler selected by routing key as an owned child of a
   * framework parent context without the generic wrapper: matching runs
   * through the group selector on the key (decoded event name), and the child
   * lifecycle keeps its own store, scope and metadata.
   */
  dispatchOwnedChild<C extends EventContext<unknown>>(
    key: unknown,
    handlers: readonly HandlerClass[],
    parent: EventContext<unknown>,
    context: (store: LifecycleStore) => Omit<C, "event" | "module">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    return Effect.flatMap(
      // Matchers may throw arbitrary values; preserve them for error handlers.
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.try({
        try: () => this.#select(key, handlers),
        catch: (error) => error,
      }),
      (prepared) => {
        const route = prepared.child();
        return route
          ? this.#routeRuntime.dispatchChildRoute<C>(
              route,
              parent,
              context,
              options,
              prepared.params,
            )
          : prepared.action(context, options, undefined, prepared.params);
      },
    );
  }

  prepareMessageDispatch<C extends EventContext<unknown>>(
    handlers: readonly HandlerClass[],
    options?: EventDispatchOptions,
    /** `owned` requires a fresh, extensible plain object from every call to the factory. */
    contextKind: "copy" | "owned" = "copy",
  ) {
    const select =
      this.#groups.get(handlers) ?? eventSelection.prepareGroup(this.#resolveCandidates(handlers));
    const inherit = contextKind === "owned" ? eventContext.adoptContext : eventContext.copyContext;
    return (value: unknown, context: (store: LifecycleStore) => Omit<C, "event" | "module">) =>
      this.#dispatchSelected<C>(
        () => this.#select(value, handlers, select),
        context,
        options,
        inherit,
      );
  }

  #dispatchSelected<C extends EventContext<unknown>>(
    select: () => Prepared,
    context: (store: LifecycleStore) => Omit<C, "event" | "module">,
    options?: EventDispatchOptions,
    inherit?: ContextInherit,
  ) {
    return Effect.flatMap(
      // Matchers may throw arbitrary values; preserve them for error handlers.
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.try({
        try: select,
        catch: (error) => error,
      }),
      (prepared) => prepared.action(context, options, inherit, prepared.params),
    );
  }

  #select(value: unknown, handlers?: readonly HandlerClass[], plan?: Select): Prepared {
    if (this.#closed) {
      throw new Error("EventBus is shut down");
    }
    let selected: Prepared | undefined;
    if (handlers === undefined) {
      selected = this.#all(value, this.#classEvent(value));
    } else {
      // Frozen groups cache their prepared plan; mutable arrays keep live
      // composition by resolving per dispatch.
      let group = plan ?? this.#groups.get(handlers);
      if (!group) {
        group = eventSelection.prepareGroup(this.#resolveCandidates(handlers));
        if (Object.isFrozen(handlers)) {
          this.#groups.set(handlers, group);
        }
      }
      selected = group(value);
    }
    if (!selected) {
      const constructor =
        value !== null && typeof value === "object" ? value.constructor : undefined;
      const name = typeof constructor === "function" ? eventName(constructor) : "message";
      throw new Error(`No handler registered for ${name}`);
    }
    return selected;
  }

  #resolveCandidates(handlers: readonly HandlerClass[]): readonly Candidate[] {
    const candidates: Candidate[] = [];
    for (const handler of new Set(handlers)) {
      const candidate = this.matchers.get(handler);
      if (candidate) {
        candidates.push(candidate);
      }
    }
    return candidates;
  }

  #classEvent(value: unknown): Prepared | undefined {
    if (typeof value === "symbol") {
      return this.#byKey.get(value);
    }
    if (value === null || typeof value !== "object") {
      return undefined;
    }
    const constructor: unknown = value.constructor;
    return typeof constructor === "function" ? this.#byKey.get(constructor) : undefined;
  }

  dispatchContextEffect<C extends EventContext<unknown>>(
    event: EventKey,
    context: (store: LifecycleStore) => Omit<C, "event" | "module">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    const action = this.routes.get(event) ?? this.#routeRuntime.bind(event);
    return action(context, options);
  }

  prepareContextDispatch<C extends EventContext<unknown>>(
    event: EventKey,
    options?: EventDispatchOptions,
    /** `owned` requires a fresh, extensible plain object from every call to the factory. */
    contextKind: "copy" | "owned" = "copy",
    envelope?: EventKey | Pick<Route, "before" | "after">,
  ) {
    const action =
      envelope === undefined
        ? (this.routes.get(event) ?? this.#routeRuntime.bind(event))
        : this.#prepareEnveloped(event, envelope);
    const inherit = contextKind === "owned" ? eventContext.adoptContext : eventContext.copyContext;
    return (context: (store: LifecycleStore) => Omit<C, "event" | "module">) =>
      action(context, options, inherit);
  }

  #prepareEnveloped(event: EventKey, envelope: EventKey | Pick<Route, "before" | "after">) {
    const route = this.#definitions.get(event);
    const policy = typeof envelope === "object" ? envelope : this.#definitions.get(envelope);
    if (!route || !policy) {
      throw new Error(`Missing lifecycle route or envelope for ${eventName(event)}`);
    }
    const name = eventName(event);
    return this.#routeRuntime.bind(event, {
      name,
      execute: this.#routeRuntime.compile(name, {
        ...route,
        before: [...policy.before, ...route.before],
        after: [...route.after, ...policy.after],
      }),
      timeout: route.timeout,
      owner: route.owner,
    });
  }

  /** Compile a module-owned envelope once; dispatch uses the same scopes and admission as registered events. */
  prepareEvent<C extends EventContext<unknown>>(
    event: EventKey,
    { handler, ...definition }: Route<C>,
    options?: EventDispatchOptions,
  ) {
    const name = eventName(event);
    const action = this.#routeRuntime.bind<C>(event, {
      name,
      execute: this.#routeRuntime.compile(name, {
        ...definition,
        handle: handler.handle.bind(handler),
      }),
      timeout: earliest(definition.timeout, this.timeout),
      owner: definition.owner,
    });
    return (context: (store: LifecycleStore) => Omit<C, "event" | "module">) =>
      action(context, options);
  }

  stop(): void {
    this.#closed = true;
  }

  async drain(): Promise<void> {
    return this.#routeRuntime.drain();
  }

  async close(): Promise<void> {
    this.stop();
    await this.drain();
  }
}
