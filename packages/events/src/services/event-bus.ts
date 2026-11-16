import { LifecycleRunner } from "@effex/core/contracts";
import { traceEffect } from "@effex/core/runtime";
import { Cause, Effect, Exit } from "effect";
import { eventName } from "../events/event-name.js";
import type { LifecycleStore } from "@effex/core/contracts";
import type { EventContext, EventKey, Route } from "../types/events.js";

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
  ) {}

  dispatch(event: object): Promise<unknown> {
    return Effect.runPromise(this.dispatchEffect(event));
  }

  dispatchEffect(event: object): Effect.Effect<unknown, unknown> {
    return this.dispatchContextEffect(event.constructor, (store) => ({
      event,
      store,
      result: undefined,
    }));
  }

  dispatchContextEffect<C extends EventContext>(
    event: EventKey,
    context: (store: LifecycleStore) => C,
  ): Effect.Effect<unknown, unknown> {
    return traceEffect(
      Effect.acquireUseRelease(
        Effect.try({
          try: () => {
            if (this.#closed) throw new Error("EventBus is shut down");
            const route = this.routes.get(event);
            if (!route) throw new Error(`No handler registered for ${eventName(event)}`);
            const pending: PendingDispatch = {};
            this.#pending.add(pending);
            return { route, pending };
          },
          catch: (error) => error,
        }),
        ({ route }) =>
          this.runner.runEffect<C>({
            name: `event:${eventName(event)}`,
            context,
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
