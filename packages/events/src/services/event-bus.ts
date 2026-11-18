import { LifecycleRunner } from "@effex/core/contracts";
import { traceEffect } from "@effex/core/runtime";
import { Cause, Effect, Exit } from "effect";
import { SecureRandom } from "effect/crypto";
import { eventName } from "../events/event-name.js";
import { matchesEvent } from "../events/matches-event.js";
import type { LifecycleStore, ModuleClass } from "@effex/core/contracts";
import type {
  EventContext,
  EventDispatchOptions,
  EventKey,
  EventMatcher,
  EventMetadata,
  HandlerClass,
  Route,
} from "../types/events.js";

interface PendingDispatch {
  completion?: Promise<PromiseSettledResult<unknown>>;
  settle?: (result: PromiseSettledResult<unknown>) => void;
}

export class EventBus {
  readonly #pending = new Set<PendingDispatch>();
  #closed = false;

  constructor(
    private readonly routes: ReadonlyMap<EventKey, Route>,
    private readonly runner: LifecycleRunner,
    private readonly module?: ModuleClass,
    private readonly matchers: ReadonlyMap<
      HandlerClass,
      { readonly event: EventKey; readonly matcher: EventMatcher }
    > = new Map(),
  ) {}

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
      (key) =>
        this.dispatchContextEffect<EventContext<unknown>>(
          key,
          (store) => ({ input: event, store, result: undefined }),
          { ...options, module: options?.module ?? this.module },
        ),
    );
  }

  dispatchMessageContextEffect<C extends EventContext<unknown>>(
    value: unknown,
    handlers: readonly HandlerClass[],
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    return Effect.flatMap(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.try({
        try: () => this.#select(value, handlers),
        catch: (error) => error,
      }),
      (key) => this.dispatchContextEffect<C>(key, context, options),
    );
  }

  #select(value: unknown, handlers?: readonly HandlerClass[]): EventKey {
    if (this.#closed) {
      throw new Error("EventBus is shut down");
    }
    let selected = handlers === undefined ? this.#classEvent(value) : undefined;
    const candidates = handlers === undefined ? this.matchers.keys() : new Set(handlers);
    for (const handler of candidates) {
      const entry = this.matchers.get(handler);
      if (!entry || !matchesEvent(entry.matcher, value)) {
        continue;
      }
      if (selected) {
        throw new Error("Multiple handlers match the event");
      }
      selected = entry.event;
    }
    if (!selected) {
      const constructor =
        value !== null && typeof value === "object" ? value.constructor : undefined;
      const name = typeof constructor === "function" ? eventName(constructor) : "message";
      throw new Error(`No handler registered for ${name}`);
    }
    return selected;
  }

  #classEvent(value: unknown): EventKey | undefined {
    if (value === null || typeof value !== "object") {
      return undefined;
    }
    const constructor: unknown = value.constructor;
    return typeof constructor === "function" && this.routes.has(constructor)
      ? constructor
      : undefined;
  }

  dispatchContextEffect<C extends EventContext<unknown>>(
    event: EventKey,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    return traceEffect(
      Effect.acquireUseRelease(
        Effect.clockWith((clock) =>
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.try({
            try: () => {
              if (this.#closed) {
                throw new Error("EventBus is shut down");
              }
              const route = this.routes.get(event);
              const name = eventName(event);
              if (!route) {
                throw new Error(`No handler registered for ${name}`);
              }
              const metadata: EventMetadata = Object.freeze({
                invocationId: SecureRandom.uuidV4Unsafe(),
                correlationId: options?.correlationId,
                causationId: options?.causationId,
                timestamp: clock.currentTimeMillisUnsafe(),
                source: options?.source,
                eventName: name,
                module: options?.module,
              });
              const pending: PendingDispatch = {};
              this.#pending.add(pending);
              return { route, pending, metadata };
            },
            catch: (error) => error,
          }),
        ),
        ({ route, metadata }) =>
          this.runner.runEffect({
            name: `event:${metadata.eventName}`,
            context: (store) => {
              const instance = context(store);
              return Object.defineProperties(instance, {
                metadata: { value: metadata, enumerable: true },
              }) as Omit<C, "metadata"> & { readonly metadata: EventMetadata };
            },
            stages: [
              ...route.before,
              {
                name: "handle",
                captureResult: true,
                hooks: [(context) => route.handler.handle(context)],
              },
              ...route.after,
            ],
          }),
        ({ pending }, exit) =>
          Effect.sync(() => {
            pending.settle?.(
              Exit.isSuccess(exit)
                ? { status: "fulfilled", value: exit.value }
                : { status: "rejected", reason: Cause.squash(exit.cause) },
            );
            this.#pending.delete(pending);
          }),
      ),
      "effex.event.dispatch",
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
