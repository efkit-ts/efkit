import { LifecycleRunner } from "@effex/core/contracts";
import { prepareTrace } from "@effex/core/runtime";
import { Cause, Clock, Context, Effect, Exit } from "effect";
import { SecureRandom, WebCrypto } from "effect/crypto";
import { eventName } from "../events/event-name.js";
import { matchesEvent } from "../events/matches-event.js";
import type { LifecycleExecution, LifecycleStore, ModuleClass } from "@effex/core/contracts";
import type {
  EventContext,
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

interface DispatchRoute {
  readonly name: string;
  readonly execute: LifecycleExecution<EventContext<unknown>>;
}

type Action = <C extends EventContext<unknown>>(
  context: (store: LifecycleStore) => Omit<C, "metadata">,
  options?: EventDispatchOptions,
) => Effect.Effect<unknown, unknown>;

interface Candidate {
  readonly action: Action;
  readonly matches: EventPredicate;
  readonly text?: string;
}

type Select = (value: unknown, initial?: Action) => Action | undefined;

function selectOrdered(entries: readonly Candidate[], value: unknown, selected?: Action) {
  for (const entry of entries) {
    if (entry.matches(value)) {
      if (selected !== undefined) {
        throw new Error("Multiple handlers match the event");
      }
      selected = entry.action;
    }
  }
  return selected;
}

function prepareGroup(entries: readonly Candidate[]): Select {
  if (entries.length < 2 || !entries.every((entry) => entry.text !== undefined)) {
    return (value, initial) => selectOrdered(entries, value, initial);
  }
  // Only literal text matches are pure. Do not reorder predicates or reads of
  // application-defined eventName getters; duplicate declarations still fail on dispatch.
  const index = new Map<string, Action | null>();
  for (const { text, action } of entries) {
    index.set(text!, index.has(text!) ? null : action);
  }
  return (value, initial) => {
    const found = typeof value === "string" ? index.get(value) : undefined;
    if (found === null || (found !== undefined && initial !== undefined)) {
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
  private readonly routes: ReadonlyMap<EventKey, Action>;
  private readonly matchers: ReadonlyMap<HandlerClass, Candidate>;
  readonly #groups = new WeakMap<readonly HandlerClass[], Select>();
  readonly #all: Select;
  #closed = false;

  constructor(
    routes: ReadonlyMap<EventKey, Route>,
    runner: LifecycleRunner,
    private readonly module?: ModuleClass,
    matchers: ReadonlyMap<
      HandlerClass,
      { readonly event: EventKey; readonly matcher: EventMatcher }
    > = new Map(),
    groups: readonly (readonly HandlerClass[])[] = [],
  ) {
    this.routes = new Map(
      [...routes].map(([event, route]) => {
        const name = eventName(event);
        const handle = route.handler.handle.bind(route.handler);
        return [
          event,
          this.#bind(event, {
            name,
            execute: runner.compile<EventContext<unknown>>({
              name: `event:${name}`,
              stages: [
                ...route.before,
                {
                  name: "handle",
                  captureResult: true,
                  hooks: [handle],
                  hookNames: [route.handlerName ?? `${route.handler.constructor.name}.handle`],
                },
                ...route.after,
              ],
            }),
          }),
        ];
      }),
    );
    this.matchers = new Map(
      [...matchers].map(([handler, { event, matcher }]) => [
        handler,
        {
          action: this.routes.get(event) ?? this.#bind(event),
          matches: matchesEvent(matcher),
          ...(matcher.kind === "text" ? { text: matcher.text } : {}),
        },
      ]),
    );
    this.#all = prepareGroup([...this.matchers.values()]);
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
    return Effect.flatMap(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.try({
        try: () => this.#select(event),
        catch: (error) => error,
      }),
      (action) =>
        action<EventContext<unknown>>((store) => ({ input: event, store, result: undefined }), {
          ...options,
          module: options?.module ?? this.module,
        }),
    );
  }

  dispatchMessageContextEffect<C extends EventContext<unknown>>(
    value: unknown,
    handlers: readonly HandlerClass[],
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    return this.#dispatchSelected<C>(() => this.#select(value, handlers), context, options);
  }

  prepareMessageDispatch<C extends EventContext<unknown>>(
    handlers: readonly HandlerClass[],
    options?: EventDispatchOptions,
  ) {
    const select = this.#groups.get(handlers) ?? prepareGroup(this.#resolveCandidates(handlers));
    return (value: unknown, context: (store: LifecycleStore) => Omit<C, "metadata">) =>
      this.#dispatchSelected<C>(() => this.#select(value, handlers, select), context, options);
  }

  #dispatchSelected<C extends EventContext<unknown>>(
    select: () => Action,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ) {
    return Effect.flatMap(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.try({
        try: select,
        catch: (error) => error,
      }),
      (action) => action<C>(context, options),
    );
  }

  #select(value: unknown, handlers?: readonly HandlerClass[], plan?: Select): Action {
    if (this.#closed) {
      throw new Error("EventBus is shut down");
    }
    let selected: Action | undefined;
    if (handlers === undefined) {
      selected = this.#all(value, this.#classEvent(value));
    } else {
      const prepared = plan ?? this.#groups.get(handlers);
      selected = prepared
        ? prepared(value)
        : selectOrdered(this.#resolveCandidates(handlers), value);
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

  #classEvent(value: unknown): Action | undefined {
    if (value === null || typeof value !== "object") {
      return undefined;
    }
    const constructor: unknown = value.constructor;
    return typeof constructor === "function" ? this.routes.get(constructor) : undefined;
  }

  dispatchContextEffect<C extends EventContext<unknown>>(
    event: EventKey,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    const action = this.routes.get(event) ?? this.#bind(event);
    return action<C>(context, options);
  }

  prepareContextDispatch<C extends EventContext<unknown>>(
    event: EventKey,
    options?: EventDispatchOptions,
  ) {
    const action = this.routes.get(event) ?? this.#bind(event);
    return (context: (store: LifecycleStore) => Omit<C, "metadata">) => action<C>(context, options);
  }

  #bind(event: EventKey, route?: DispatchRoute): Action {
    return (context, options) => this.#runRoute(route, event, context, options);
  }

  #runRoute<C extends EventContext<unknown>>(
    route: DispatchRoute | undefined,
    event: EventKey,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ) {
    return this.#traceDispatch(
      Effect.suspend(() => {
        const pending: PendingDispatch = {};
        // Install cleanup before admission. The closed check and Set insertion
        // are synchronous; scope finalizers still run before drain can settle.
        return Effect.onExitPrimitive(
          Effect.withFiber((fiber) => {
            let metadata: EventMetadata;
            try {
              if (this.#closed) {
                throw new Error("EventBus is shut down");
              }
              if (!route) {
                throw new Error(`No handler registered for ${eventName(event)}`);
              }
              metadata = Object.freeze({
                invocationId: invocationId(),
                correlationId: options?.correlationId,
                causationId: options?.causationId,
                timestamp: fiber.getRef(Clock.Clock).currentTimeMillisUnsafe(),
                source: options?.source,
                eventName: route.name,
                module: options?.module,
              });
            } catch (error) {
              return Effect.fail(error);
            }
            this.#pending.add(pending);
            return route.execute(
              (store) =>
                Object.defineProperty(context(store), "metadata", {
                  value: metadata,
                  enumerable: true,
                }) as C,
            );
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
