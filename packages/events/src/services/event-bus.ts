import { LifecycleRunner } from "@effex/core/contracts";
import { CurrentLifecycleContext, prepareTrace } from "@effex/core/runtime";
import { Cause, Clock, Context, Effect, Exit } from "effect";
import { SecureRandom, WebCrypto } from "effect/crypto";
import { eventName } from "../events/event-name.js";
import { matchesEvent } from "../events/matches-event.js";
import { ordered } from "../events/ordered.js";
import type { LifecycleExecution, LifecycleStore, ModuleClass } from "@effex/core/contracts";
import type {
  EventContext,
  EventOrder,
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

interface PendingDispatch {
  completion?: Promise<PromiseSettledResult<unknown>>;
  settle?: (result: PromiseSettledResult<unknown>) => void;
}

interface DispatchRoute<C extends EventContext<unknown> = EventContext<unknown>> {
  readonly name: string;
  readonly execute: LifecycleExecution<C>;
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
  /** Literal `eventName` matcher; declared, not read off incoming events. */
  readonly keyedEventName?: string;
  /** Selected bundle: action plus everything dispatch needs, no re-lookup. */
  readonly prepared: Prepared;
}

/** A selected handler with everything dispatch needs: no re-lookup after selection. */
interface Prepared {
  readonly action: Action;
  readonly declared: EventKey;
  /** Compiled child lifecycle for owned dispatch; memoized on first use. */
  readonly child: () => DispatchRoute | undefined;
}

type Select = (value: unknown, initial?: Prepared) => Prepared | undefined;

interface ErrorPlans {
  readonly root: ModuleClass;
  readonly routes: ReadonlyMap<
    ModuleClass,
    readonly {
      readonly name: string;
      readonly handler: EventHandler<unknown>;
      readonly matches: EventPredicate;
      readonly priority: number;
      readonly order?: EventOrder;
    }[]
  >;
}

const handlingError = Context.Reference<boolean>("effex/events/handlingError", {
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

const ambiguous: unique symbol = Symbol("effex/events/ambiguous");
type KeyedFamily = "text" | "eventName" | "identity";
type KeyedMap = Map<unknown, Prepared | typeof ambiguous>;

function keyCandidates(
  entries: readonly Candidate[],
): { family: KeyedFamily; map: KeyedMap } | undefined {
  let family: KeyedFamily | undefined;
  const map: KeyedMap = new Map();
  for (const entry of entries) {
    let kind: KeyedFamily;
    let key: unknown;
    if (entry.text !== undefined) {
      kind = "text";
      key = entry.text;
    } else if (entry.keyedEventName !== undefined) {
      kind = "eventName";
      key = entry.keyedEventName;
    } else if (typeof entry.event === "symbol") {
      kind = "identity";
      key = entry.event;
    } else if (typeof entry.event === "function") {
      kind = "identity";
      key = entry.event;
    } else {
      // Predicates and reads of application-defined eventName getters stay ordered.
      return undefined;
    }
    if (family === undefined) {
      family = kind;
    } else if (family !== kind) {
      // Mixed families cannot preserve ordered ambiguity; keep scanning.
      return undefined;
    }
    map.set(key, map.has(key) ? ambiguous : entry.prepared);
  }
  return family === undefined ? undefined : { family, map };
}

function selectKeyed(
  family: KeyedFamily,
  map: KeyedMap,
  value: unknown,
): Prepared | typeof ambiguous | undefined {
  if (family === "text") {
    return typeof value === "string" ? map.get(value) : undefined;
  }
  if (family === "eventName") {
    return typeof value === "object" &&
      value !== null &&
      "eventName" in value &&
      typeof value.eventName === "string"
      ? map.get(value.eventName)
      : undefined;
  }
  if (typeof value === "symbol") {
    return map.get(value);
  }
  return value !== null && typeof value === "object"
    ? map.get((value as object).constructor)
    : undefined;
}

function prepareGroup(entries: readonly Candidate[]): Select {
  const sorted = ordered(entries);
  if (sorted.some((entry) => (entry.priority ?? 0) !== 0)) {
    return (value, initial) => selectOrdered(sorted, value, initial);
  }
  const keyed = entries.length >= 2 ? keyCandidates(entries) : undefined;
  if (!keyed) {
    return (value, initial) => selectOrdered(sorted, value, initial);
  }
  const { family, map } = keyed;
  return (value, initial) => {
    const found = selectKeyed(family, map, value);
    if (found === ambiguous || (found !== undefined && initial !== undefined)) {
      throw new Error("Multiple handlers match the event");
    }
    return found ?? initial;
  };
}

function invocationId(): string {
  const crypto = WebCrypto.WebCrypto.defaultValue();
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : SecureRandom.uuidV4Unsafe();
}

export class EventBus {
  readonly #pending = new Set<PendingDispatch>();
  readonly #traceDispatch = prepareTrace("effex.event.dispatch", () => Context.empty());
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
          ? { name: eventName(event), execute: this.#compileRoute(eventName(event), bound) }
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
  ) {
    return Effect.withFiber((fiber) => {
      if (this.#closed) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return Effect.fail(new Error("EventBus is shut down"));
      }
      const metadata = childMetadata(route, parent.metadata, options, fiber.getRef(currentClock));
      return route.execute((store) => {
        const child = adoptContext(context(store), parent);
        Object.defineProperty(child, "parent", { value: parent, enumerable: true });
        return Object.defineProperty(child, "metadata", {
          value: metadata,
          enumerable: true,
        }) as C;
      });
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
  ) {
    this.#definitions = new Map(
      [...routes].map(([event, { handler, ...route }]) => [
        event,
        { ...route, handle: handler.handle.bind(handler) },
      ]),
    );
    this.routes = new Map(
      [...this.#definitions].map(([event, route]) => {
        const name = eventName(event);
        let execute = route.deferCompilation ? undefined : this.#compileRoute(name, route);
        const action = this.#bind(event, {
          name,
          execute: execute ?? ((context) => (execute ??= this.#compileRoute(name, route))(context)),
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
          matches: matcher
            ? matchesEvent(matcher)
            : (value) =>
                typeof event === "symbol"
                  ? value === event
                  : typeof value === "object" && value !== null && value.constructor === event,
          ...(matcher?.kind === "text" ? { text: matcher.text } : {}),
          ...(matcher?.kind === "eventName" ? { keyedEventName: matcher.eventName } : {}),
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
      const tiers = new Map<number, Candidate[]>();
      for (const { name, handler, priority, matches, order } of routes) {
        const action = this.#bind(handler.constructor, {
          name,
          execute: runner.compile({
            name: `error:${name}`,
            stages: [
              {
                name: "handle",
                captureResult: true,
                hooks: [handler.handle.bind(handler)],
              },
            ],
          }),
        });
        const tier = tiers.get(priority) ?? [];
        tier.push({
          matches,
          action,
          ...order,
          prepared: { action, declared: handler.constructor, child: () => undefined },
        });
        tiers.set(priority, tier);
      }
      const tiersInOrder = [...tiers.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, entries]) => prepareGroup(entries));
      this.#errorGroups.set(owner, (input) => {
        for (const tier of tiersInOrder) {
          const selected = tier(input);
          if (selected) {
            return selected;
          }
        }
        return undefined;
      });
    }
    for (const group of groups) {
      if (Object.isFrozen(group)) {
        this.#groups.set(group, prepareGroup(this.#resolveCandidates(group)));
      }
    }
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

  hasErrorHandlers(module = this.errors?.root): boolean {
    return module !== undefined && this.#errorGroups.has(module);
  }

  dispatchError(
    cause: Cause.Cause<unknown>,
    options: ErrorDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    const module = options.module ?? this.errors?.root;
    const select = module && this.#errorGroups.get(module);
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
   * Dispatch a selected handler as an owned child of a framework parent context
   * without the generic wrapper: matching still runs through the group selector,
   * and the child lifecycle keeps its own store, scope and metadata.
   */
  dispatchOwnedChild<C extends EventContext<unknown>>(
    value: unknown,
    handlers: readonly HandlerClass[],
    parent: EventContext<unknown>,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    return Effect.flatMap(
      Effect.try({
        try: () => this.#select(value, handlers),
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        catch: (error) => error,
      }),
      (prepared) => {
        const route = prepared.child();
        return route
          ? this.#dispatchChildRoute<C>(route, parent, context, options)
          : prepared.action(context, options);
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
      Effect.try({
        try: select,
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        catch: (error) => error,
      }),
      (prepared) => prepared.action(context, options, inherit),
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
      const prepared = plan ?? this.#groups.get(handlers);
      selected = prepared
        ? prepared(value)
        : selectOrdered(ordered(this.#resolveCandidates(handlers)), value);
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
    });
    return (context: (store: LifecycleStore) => Omit<C, "metadata">) => action(context, options);
  }

  #bind<C extends EventContext<unknown> = EventContext<unknown>>(
    event: EventKey,
    route?: DispatchRoute<C>,
  ): Action<C> {
    return (context, options, inherit) => this.#runRoute(route, event, context, options, inherit);
  }

  #runRoute<C extends EventContext<unknown>>(
    route: DispatchRoute<C> | undefined,
    event: EventKey,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options: EventDispatchOptions | undefined,
    inherit = copyContext,
  ) {
    return this.#traceDispatch(
      Effect.suspend(() => {
        const pending: PendingDispatch = {};
        // Install cleanup before admission. The closed check and Set insertion
        // are synchronous; scope finalizers still run before drain can settle.
        return Effect.onExitPrimitive(
          Effect.withFiber((fiber) => {
            let metadata: EventMetadata;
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
            } catch (error) {
              return Effect.fail(error);
            }
            this.#pending.add(pending);
            return route.execute((store) => {
              const own = context(store);
              const child = parent ? inherit(own, parent) : own;
              if (parent) {
                Object.defineProperty(child, "parent", { value: parent, enumerable: true });
              }
              return Object.defineProperty(child, "metadata", {
                value: metadata,
                enumerable: true,
              }) as C;
            });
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
