import { EventBus } from "@efkit/event-bus";
import * as Effect from "effect/Effect";
import type { DispatcherInput, DispatcherResult } from "../types/dispatcher.js";
import type { EventDispatchOptions, EventKey, HandlerClass } from "../types/events.js";

export class Dispatcher {
  constructor(
    private readonly bus: EventBus,
    private readonly handlers: ReadonlyMap<HandlerClass, EventKey>,
    /** The registered handlers by the exact event name their `@On` declares. */
    private readonly names: ReadonlyMap<string, HandlerClass> = new Map(),
  ) {}

  /** Runs a handler, given as its class or as the event name its `@On` declares. */
  dispatch<H extends HandlerClass>(
    handler: H,
    input: DispatcherInput<H>,
    options?: EventDispatchOptions,
  ): Promise<DispatcherResult<H>>;
  dispatch(name: string, input: unknown, options?: EventDispatchOptions): Promise<unknown>;
  dispatch(
    handler: HandlerClass | string,
    input: unknown,
    options?: EventDispatchOptions,
  ): Promise<unknown> {
    return Effect.runPromise(this.dispatchEffect(handler as string, input, options));
  }

  dispatchEffect<H extends HandlerClass>(
    handler: H,
    input: DispatcherInput<H>,
    options?: EventDispatchOptions,
  ): Effect.Effect<DispatcherResult<H>, unknown>;
  dispatchEffect(
    name: string,
    input: unknown,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown>;
  dispatchEffect(
    target: HandlerClass | string,
    input: unknown,
    options?: EventDispatchOptions,
  ): Effect.Effect<unknown, unknown> {
    return Effect.suspend(() => {
      const handler = typeof target === "string" ? this.names.get(target) : target;
      const event = handler && this.handlers.get(handler);
      if (!handler || !event) {
        return Effect.fail(
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          new Error(
            `No dispatcher handler registered for ${typeof target === "string" ? target : target.name}`,
          ),
        );
      }
      const owner = this.bus.ownerOf(handler);
      return this.bus
        .dispatchContextEffect(
          event,
          (store) => ({
            handler,
            input,
            payload: undefined,
            store,
            result: undefined,
          }),
          options,
        )
        .pipe(
          Effect.catchCause((cause) =>
            this.bus.reportError(cause, {
              ...options,
              source: options?.source ?? "events",
              step: "event.dispatch",
              ...(owner ? { module: owner } : {}),
            }),
          ),
        );
    });
  }
}
