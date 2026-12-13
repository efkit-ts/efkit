import { Effect } from "effect";
import type { DispatcherInput, DispatcherResult } from "../types/dispatcher.js";
import type { EventDispatchOptions, EventKey, HandlerClass } from "../types/events.js";
import { EventBus } from "./event-bus.js";

export class Dispatcher {
  constructor(
    private readonly bus: EventBus,
    private readonly handlers: ReadonlyMap<HandlerClass, EventKey>,
  ) {}

  dispatch<H extends HandlerClass>(
    handler: H,
    input: DispatcherInput<H>,
    options?: EventDispatchOptions,
  ): Promise<DispatcherResult<H>> {
    return Effect.runPromise(this.dispatchEffect(handler, input, options));
  }

  dispatchEffect<H extends HandlerClass>(
    handler: H,
    input: DispatcherInput<H>,
    options?: EventDispatchOptions,
  ): Effect.Effect<DispatcherResult<H>, unknown> {
    return Effect.suspend(() => {
      const event = this.handlers.get(handler);
      if (!event) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return Effect.fail(new Error(`No dispatcher handler registered for ${handler.name}`));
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
    }) as Effect.Effect<DispatcherResult<H>, unknown>;
  }
}
