import { LifecycleRunner } from "@effex/core/contracts";
import { traceEffect } from "@effex/core/runtime";
import { Cause, Effect, Exit } from "effect";
import { SecureRandom } from "effect/crypto";
import { eventName } from "../events/event-name.js";
import type { LifecycleStore, ModuleClass } from "@effex/core/contracts";
import type {
  EventContext,
  EventDispatchOptions,
  EventKey,
  EventMetadata,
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
  ) {}

  dispatch(event: object, options?: EventDispatchOptions): Promise<unknown> {
    return Effect.runPromise(this.dispatchEffect(event, options));
  }

  dispatchEffect(event: object, options?: EventDispatchOptions): Effect.Effect<unknown, unknown> {
    return this.dispatchContextEffect(
      event.constructor,
      (store) => ({
        input: event,
        store,
        result: undefined,
      }),
      { ...options, module: options?.module ?? this.module },
    );
  }

  dispatchContextEffect<C extends EventContext>(
    event: EventKey,
    context: (store: LifecycleStore) => Omit<C, "metadata">,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    return traceEffect(
      Effect.acquireUseRelease(
        Effect.clockWith((clock) =>
          Effect.try({
            try: () => {
              if (this.#closed) throw new Error("EventBus is shut down");
              const route = this.routes.get(event);
              const name = eventName(event);
              if (!route) throw new Error(`No handler registered for ${name}`);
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
