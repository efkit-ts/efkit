import { Effect, Schedule } from "effect";
import type { EventBus } from "@effex/events";
import type { ModuleClass } from "@effex/core/contracts";
import type {
  MessagingEventContext,
  MessagingModuleOptions,
  MessagingRecord,
} from "../types/messaging.js";

export function dispatchMessage(
  bus: EventBus,
  module: ModuleClass,
  options: MessagingModuleOptions,
  record: MessagingRecord,
): Effect.Effect<void, unknown> {
  return Effect.gen(function* () {
    // @effect-diagnostics-next-line unknownInEffectCatch:off
    const message = yield* Effect.try({
      try: () => options.codec.decode(record.value),
      catch: (error) => error,
    });
    yield* bus
      .dispatchMessageContextEffect<MessagingEventContext>(
        message,
        options.handlers,
        (store) => ({ input: message, message, record, store, result: undefined }),
        { source: "messaging", module },
      )
      .pipe(
        Effect.retry({
          times: 3,
          schedule: Schedule.exponential("100 millis").pipe(Schedule.jittered),
        }),
      );
  });
}
