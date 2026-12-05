import type {
  LifecycleExecution,
  LifecycleStore,
  ModuleClass,
  ModuleEffectContext,
  OperationScope,
} from "@efkit/core/contracts";
import { LifecycleRunner } from "@efkit/core/contracts";
import { CurrentLifecycleContext, prepareTrace } from "@efkit/core/runtime";
import { Cause, Clock, Context, Effect, Exit } from "effect";
import { SecureRandom, WebCrypto } from "effect/crypto";
import type { EventPattern } from "../events/event-pattern.js";
import type {
  EventContext,
  EventOrder,
  EventParams,
  ErrorDispatchOptions,
  EventHandler,
  EventDispatchOptions,
  EventKey,
  EventMatcher,
  EventMetadata,
  EventPredicate,
  HandlerClass,
  Route,
} from "../types/events.js";
import { applyDeadline } from "../events/apply-deadline.js";
import { CurrentDeadline } from "../events/current-deadline.js";
import { eventName } from "../events/event-name.js";
import { matchesEvent } from "../events/matches-event.js";
import { ordered } from "../events/ordered.js";
import { patternGroup } from "../events/pattern-group.js";
import { toBudget } from "../events/to-budget.js";

interface PendingDispatch {
  completion?: Promise<PromiseSettledResult<unknown>>;
  settle?: (result: PromiseSettledResult<unknown>) => void;
}

interface DispatchRoute<C extends EventContext<unknown> = EventContext<unknown>> {
  readonly name: string;
  readonly execute: LifecycleExecution<C>;
  /** The handler's execution budget in milliseconds; a dispatch option may shorten it. */
  readonly timeout?: number | undefined;
  /** The module whose Effect context the route runs in. */
  readonly owner?: ModuleClass | undefined;
}

type BoundRoute<C extends EventContext<unknown> = EventContext<unknown>> = Omit<
  Route<C>,
  "handler"
> & {
  readonly handle: (this: void, context: C) => ReturnType<Route<C>["handler"]["handle"]>;
};

type Action<C extends EventContext<unknown> = EventContext<unknown>> = (
  context: (store: LifecycleStore) => Omit<C, "metadata">,
  options?: EventDispatchOptions,
  inherit?: typeof copyContext,
  params?: EventParams,
) => Effect.Effect<unknown, unknown>;

function copyContext(own: object, parent: EventContext<unknown>): object {
  return Object.create(parent, Object.getOwnPropertyDescriptors(own)) as object;
}

function adoptContext(own: object, parent: EventContext<unknown>): object {
  return Object.setPrototypeOf(own, parent);
}

interface Candidate extends EventOrder {
  readonly action: Action;
  readonly matches: EventPredicate;
  readonly text?: string;
  readonly event?: EventKey;
  /** Compiled declaration when matched through the pattern tier. */
  readonly pattern?: EventPattern;
  /** Selected bundle: action plus everything dispatch needs, no re-lookup. */
  readonly prepared: Prepared;
}

/** A selected handler with everything dispatch needs: no re-lookup after selection. */
interface Prepared {
  readonly action: Action;
  readonly declared: EventKey;
  /** Compiled child lifecycle for owned dispatch; memoized on first use. */
  readonly child: () => DispatchRoute | undefined;
  /** Pattern parameters when selected through the pattern tier. */
  readonly params?: EventParams;
}

type Select = (value: unknown, initial?: Prepared) => Prepared | undefined;

interface ErrorPlans {
  readonly root: ModuleClass;
  readonly routes: ReadonlyMap<
    ModuleClass,
    readonly {
      readonly handler: EventHandler<unknown>;
      readonly matches: EventPredicate;
    }[]
  >;
}

const handlingError = Context.Reference<boolean>("efkit/events/handlingError", {
  defaultValue: () => false,
});

const currentClock = Clock.Clock;

function childMetadata(
  route: { readonly name: string },
  parent: EventMetadata,
  options: EventDispatchOptions | undefined,
  clock: { currentTimeMillisUnsafe(): number },
): EventMetadata {
  return Object.freeze({
    invocationId: invocationId(),
    correlationId: options?.correlationId ?? parent.correlationId ?? parent.invocationId,
    causationId: options?.causationId ?? parent.invocationId,
    timestamp: clock.currentTimeMillisUnsafe(),
    source: options?.source,
    eventName: route.name,
    module: options?.module,
  });
}

function selectOrdered(entries: readonly Candidate[], value: unknown, selected?: Prepared) {
  let priority: number | undefined;
  for (const entry of entries) {
    if (priority !== undefined && (entry.priority ?? 0) < priority) {
      break;
    }
    if (entry.matches(value)) {
      if (selected !== undefined) {
        throw new Error("Multiple handlers match the event");
      }
      selected = entry.prepared;
      priority = entry.priority ?? 0;
    }
  }
  return selected;
}

const ambiguous: unique symbol = Symbol("efkit/events/ambiguous");

/**
 * Exact literal tier: one family per group, monomorphic `Map.get` with zero
 * per-dispatch allocations. Literal string names are the common case; symbol
 * and class identities serve the transport-seam declarations.
 */
function keyCandidates(
  entries: readonly Candidate[],
): Map<unknown, Prepared | typeof ambiguous> | undefined {
  const map = new Map<unknown, Prepared | typeof ambiguous>();
  for (const entry of entries) {
    if (entry.text === undefined) {
      // Patterns and transport identities do not join the literal map.
      return undefined;
    }
    map.set(entry.text, map.has(entry.text) ? ambiguous : entry.prepared);
  }
  return map;
}

function selectLiteral(
  map: Map<unknown, Prepared | typeof ambiguous>,
  value: unknown,
  initial: Prepared | undefined,
): Prepared | undefined {
  if (typeof value !== "string") {
    return initial;
  }
  const found = map.get(value);
  if (found === ambiguous || (found !== undefined && initial !== undefined)) {
    throw new Error("Multiple handlers match the event");
  }
  return found ?? initial;
}

/**
 * Two-tier selection: exact literals through the plain map, then compiled
 * patterns in specificity order. Transport symbol/class identities resolve
 * through the same group's identity path. `priority` orders whole tiers, each
 * with its own keyed/pattern/ordered lookup; the first tier that selects
 * wins, and ambiguity within a tier still throws at dispatch.
 */
function prepareGroup(entries: readonly Candidate[]): Select {
  const sorted = ordered(entries);
  if (sorted.some((entry) => (entry.priority ?? 0) !== 0)) {
    const tiers = new Map<number, Candidate[]>();
    for (const entry of sorted) {
      const key = entry.priority ?? 0;
      const tier = tiers.get(key) ?? [];
      // Priority is consumed here; tiers select internally at equal priority.
      tier.push(entry.priority === undefined ? entry : { ...entry, priority: 0 });
      tiers.set(key, tier);
    }
    const selects = [...tiers.entries()]
      .sort(([a], [b]) => b - a)
      .map(([, tier]) => prepareGroup(tier));
    return (value, initial) => {
      for (const select of selects) {
        const selected = select(value, initial);
        if (selected !== undefined) {
          return selected;
        }
      }
      return undefined;
    };
  }
  const patterns = entries.filter((entry) => entry.pattern !== undefined);
  const literals = entries.filter(
    (entry) => entry.pattern === undefined && entry.text !== undefined,
  );
  const identities = new Map<unknown, Prepared>();
  for (const entry of entries) {
    if (entry.pattern === undefined && entry.text === undefined && entry.event !== undefined) {
      identities.set(entry.event, entry.prepared);
    }
  }
  const keyed = literals.length >= 1 ? keyCandidates(literals) : undefined;
  const compiled = patterns.length
    ? patternGroup(patterns.map((entry) => ({ pattern: entry.pattern!, value: entry.prepared })))
    : undefined;
  const byIdentity = identities.size ? identities : undefined;
  if (!keyed && !compiled && !byIdentity) {
    return (value, initial) => selectOrdered(sorted, value, initial);
  }
  return (value, initial) => {
    if (byIdentity !== undefined) {
      const identity = identitySelect(byIdentity, value);
      if (identity !== undefined) {
        return identity;
      }
    }
    if (keyed !== undefined) {
      const literal = selectLiteral(keyed, value, initial);
      if (literal !== undefined) {
        return literal;
      }
    }
    if (compiled !== undefined && typeof value === "string") {
      const hit = compiled.select(value);
      if (hit) {
        return { ...hit.value, params: hit.params };
      }
    }
    return selectOrdered(sorted, value, initial);
  };
}

function identitySelect(map: Map<unknown, Prepared>, value: unknown): Prepared | undefined {
  if (typeof value === "symbol") {
    return map.get(value);
  }
  return undefined;
}

function earliest(first: number | undefined, second: number | undefined) {
  if (first === undefined) {
    return second;
  }
  return second === undefined ? first : Math.min(first, second);
}

function invocationId(): string {
  const crypto = WebCrypto.WebCrypto.defaultValue();
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : SecureRandom.uuidV4Unsafe();
}

export class EventBus {
  readonly #pending = new Set<PendingDispatch>();
  readonly #traceDispatch = prepareTrace("efkit.event.dispatch", () => Context.empty());
  readonly #definitions: ReadonlyMap<EventKey, BoundRoute>;
  private readonly routes: ReadonlyMap<EventKey, Action>;
  private readonly matchers: ReadonlyMap<HandlerClass, Candidate>;
  readonly #groups = new WeakMap<readonly HandlerClass[], Select>();
  readonly #byKey = new Map<EventKey, Prepared>();
  readonly #all: Select;
  readonly #errorGroups = new Map<ModuleClass, Select>();
  readonly #owners = new WeakMap<Action, ModuleClass>();
  #closed = false;

  /** Memoize the compiled child lifecycle for one declared event; compiled once, never per dispatch. */
  #childFactory(event: EventKey) {
    let cached: DispatchRoute | undefined;
    return () =>
      (cached ??= (() => {
        const bound = this.#definitions.get(event);
        return bound
          ? {
              name: eventName(event),
              execute: this.#compileRoute(eventName(event), bound),
              timeout: bound.timeout,
              owner: bound.owner,
            }
          : undefined;
      })());
  }

  /**
   * Run a message route as an owned child of `parent` on the current fiber:
   * one metadata object and context, fresh store and scope, no generic-dispatch
   * wrapper. Reuses the compiled lifecycle; failures keep the route's identity.
   */
  #dispatchChildRoute<C extends EventContext<unknown>>(
    route: DispatchRoute,
    parent: EventContext<unknown>,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options: EventDispatchOptions | undefined,
    params: EventParams | undefined,
  ) {
    return Effect.withFiber((fiber) => {
      if (this.#closed) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return Effect.fail(new Error("EventBus is shut down"));
      }
      const metadata = childMetadata(route, parent.metadata, options, fiber.getRef(currentClock));
      let budget: number | undefined;
      if (options?.timeout !== undefined) {
        try {
          budget = toBudget(options.timeout, "Event dispatch timeout");
        } catch (error) {
          return Effect.fail(error);
        }
      }
      const execution = this.#owned(
        route,
        route.execute((store) => {
          const child = adoptContext(context(store), parent);
          Object.defineProperty(child, "parent", { value: parent, enumerable: true });
          Object.defineProperty(child, "metadata", {
            value: metadata,
            enumerable: true,
          });
          if (params !== undefined) {
            Object.defineProperty(child, "params", { value: params, enumerable: true });
          }
          return child as C;
        }),
      );
      // A child shares the caller's operation; a budget may only shorten the inherited deadline.
      return budget === undefined && route.timeout === undefined
        ? execution
        : applyDeadline(
            execution,
            route.name,
            metadata.timestamp,
            fiber.getRef(CurrentDeadline),
            budget,
            route.timeout,
          );
    });
  }

  constructor(
    routes: ReadonlyMap<EventKey, Route>,
    private readonly runner: LifecycleRunner,
    private readonly module?: ModuleClass,
    matchers: ReadonlyMap<
      HandlerClass,
      { readonly event: EventKey; readonly matcher: EventMatcher | undefined } & EventOrder
    > = new Map(),
    groups: readonly (readonly HandlerClass[])[] = [],
    private readonly errors?: ErrorPlans,
    private readonly operations?: OperationScope,
    private readonly contexts?: ModuleEffectContext,
    private readonly timeout?: number,
  ) {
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
        // Compilation is uniformly lazy and memoized on first dispatch:
        // startup never pays for events that never run.
        let execute: ((context: never) => Effect.Effect<unknown, unknown, unknown>) | undefined;
        const action = this.#bind(event, {
          name,
          execute: ((context: never) => {
            execute ??= this.#compileRoute(name, route);
            return execute(context);
          }) as LifecycleExecution<EventContext<unknown>>,
          timeout: route.timeout,
          owner: route.owner,
        });
        if (route.owner) {
          this.#owners.set(action, route.owner);
        }
        this.#byKey.set(event, { action, declared: event, child: this.#childFactory(event) });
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
            action: this.#bind(event),
            declared: event,
            child: this.#childFactory(event),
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
    this.#all = prepareGroup(allMatchers);
    for (const [owner, routes] of errors?.routes ?? []) {
      // The first handler, in `errorHandlers` order, whose matcher accepts the failure runs.
      const ordered = routes.map(({ handler, matches }) => {
        const action = this.#bind(handler.constructor, {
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
        this.#groups.set(group, prepareGroup(this.#resolveCandidates(group)));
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
    context: (store: LifecycleStore) => Omit<C, "metadata">,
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
    context: (store: LifecycleStore) => Omit<C, "metadata">,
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
          ? this.#dispatchChildRoute<C>(route, parent, context, options, prepared.params)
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
    const select = this.#groups.get(handlers) ?? prepareGroup(this.#resolveCandidates(handlers));
    const inherit = contextKind === "owned" ? adoptContext : copyContext;
    return (value: unknown, context: (store: LifecycleStore) => Omit<C, "metadata">) =>
      this.#dispatchSelected<C>(
        () => this.#select(value, handlers, select),
        context,
        options,
        inherit,
      );
  }

  #dispatchSelected<C extends EventContext<unknown>>(
    select: () => Prepared,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
    inherit?: typeof copyContext,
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
        group = prepareGroup(this.#resolveCandidates(handlers));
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
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    const action = this.routes.get(event) ?? this.#bind(event);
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
        ? (this.routes.get(event) ?? this.#bind(event))
        : this.#prepareEnveloped(event, envelope);
    const inherit = contextKind === "owned" ? adoptContext : copyContext;
    return (context: (store: LifecycleStore) => Omit<C, "metadata">) =>
      action(context, options, inherit);
  }

  #prepareEnveloped(event: EventKey, envelope: EventKey | Pick<Route, "before" | "after">) {
    const route = this.#definitions.get(event);
    const policy = typeof envelope === "object" ? envelope : this.#definitions.get(envelope);
    if (!route || !policy) {
      throw new Error(`Missing lifecycle route or envelope for ${eventName(event)}`);
    }
    const name = eventName(event);
    return this.#bind(event, {
      name,
      execute: this.#compileRoute(name, {
        ...route,
        before: [...policy.before, ...route.before],
        after: [...route.after, ...policy.after],
      }),
      timeout: route.timeout,
      owner: route.owner,
    });
  }

  #compileRoute<C extends EventContext<unknown>>(name: string, route: BoundRoute<C>) {
    return this.runner.compile<C>({
      name: `event:${name}`,
      stages: [
        ...route.before,
        { name: "handle", captureResult: true, hooks: [route.handle] },
        ...route.after,
      ],
    });
  }

  /** Compile a module-owned envelope once; dispatch uses the same scopes and admission as registered events. */
  prepareEvent<C extends EventContext<unknown>>(
    event: EventKey,
    { handler, ...definition }: Route<C>,
    options?: EventDispatchOptions,
  ) {
    const name = eventName(event);
    const action = this.#bind<C>(event, {
      name,
      execute: this.#compileRoute(name, {
        ...definition,
        handle: handler.handle.bind(handler),
      }),
      timeout: earliest(definition.timeout, this.timeout),
      owner: definition.owner,
    });
    return (context: (store: LifecycleStore) => Omit<C, "metadata">) => action(context, options);
  }

  #bind<C extends EventContext<unknown> = EventContext<unknown>>(
    event: EventKey,
    route?: DispatchRoute<C>,
  ): Action<C> {
    return (context, options, inherit, params) =>
      this.#runRoute(route, event, context, options, inherit, params);
  }

  /**
   * Runs a route in its owner's Effect context when the owner sees Effect-key
   * providers or native Layers. Called inside the operation and deadline
   * wrappers, so what they install is part of the context being projected.
   */
  #owned<C extends EventContext<unknown>>(
    route: DispatchRoute<C>,
    execution: Effect.Effect<unknown, unknown>,
  ): Effect.Effect<unknown, unknown> {
    const contexts = this.contexts;
    const owner = route.owner;
    if (contexts === undefined || owner === undefined || !contexts.affects(owner)) {
      return execution; // the owner sees no capability key: existing path
    }
    return Effect.updateContext(
      execution,
      (incoming) => contexts.project(owner, incoming) ?? incoming,
    );
  }

  #runRoute<C extends EventContext<unknown>>(
    route: DispatchRoute<C> | undefined,
    event: EventKey,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options: EventDispatchOptions | undefined,
    inherit = copyContext,
    params?: EventParams,
  ) {
    return this.#traceDispatch(
      Effect.suspend(() => {
        const pending: PendingDispatch = {};
        // Install cleanup before admission. The closed check and Set insertion
        // are synchronous; scope finalizers still run before drain can settle.
        return Effect.onExitPrimitive(
          Effect.withFiber((fiber) => {
            let metadata: EventMetadata;
            let budget: number | undefined;
            const inherited = fiber.getRef(CurrentLifecycleContext);
            const parent =
              inherited && "metadata" in inherited
                ? (inherited as EventContext<unknown>)
                : undefined;
            try {
              if (this.#closed) {
                throw new Error("EventBus is shut down");
              }
              if (!route) {
                throw new Error(`No handler registered for ${eventName(event)}`);
              }
              metadata = Object.freeze({
                invocationId: invocationId(),
                correlationId:
                  options?.correlationId ??
                  parent?.metadata.correlationId ??
                  parent?.metadata.invocationId,
                causationId: options?.causationId ?? parent?.metadata.invocationId,
                timestamp: fiber.getRef(Clock.Clock).currentTimeMillisUnsafe(),
                source: options?.source,
                eventName: route.name,
                module: options?.module,
              });
              budget =
                options?.timeout === undefined
                  ? undefined
                  : toBudget(options.timeout, "Event dispatch timeout");
            } catch (error) {
              return Effect.fail(error);
            }
            this.#pending.add(pending);
            let execution = route.execute((store) => {
              const own = context(store);
              const child = parent ? inherit(own, parent) : own;
              if (parent) {
                Object.defineProperty(child, "parent", { value: parent, enumerable: true });
              }
              Object.defineProperty(child, "metadata", {
                value: metadata,
                enumerable: true,
              });
              if (params !== undefined) {
                Object.defineProperty(child, "params", { value: params, enumerable: true });
              }
              return child as C;
            });
            execution = this.#owned(route, execution);
            // The deadline wraps the lifecycle; a local budget only shortens an inherited one.
            if (budget !== undefined || route.timeout !== undefined) {
              execution = applyDeadline(
                execution,
                route.name,
                metadata.timestamp,
                fiber.getRef(CurrentDeadline),
                budget,
                route.timeout,
              );
            }
            // A top-level dispatch is one DI operation; child dispatches share the caller's.
            return parent === undefined && this.operations
              ? this.operations.run(execution)
              : execution;
          }),
          (exit) => {
            pending.settle?.(
              Exit.isSuccess(exit)
                ? { status: "fulfilled", value: exit.value }
                : { status: "rejected", reason: Cause.squash(exit.cause) },
            );
            this.#pending.delete(pending);
            return undefined;
          },
        );
      }),
    );
  }

  stop(): void {
    this.#closed = true;
  }

  async drain(): Promise<void> {
    const results = await Promise.all(
      [...this.#pending].map((pending) => {
        pending.completion ??= new Promise((resolve) => {
          pending.settle = resolve;
        });
        return pending.completion;
      }),
    );
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) {
      throw new AggregateError(
        failures.map((result) => result.reason),
        "Event dispatch failed during shutdown",
      );
    }
  }

  async close(): Promise<void> {
    this.stop();
    await this.drain();
  }
}
