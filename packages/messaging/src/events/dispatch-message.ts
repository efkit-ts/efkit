import { Effect, Schedule } from "effect";
import type { EventBus } from "@effex/events";
import type { ModuleClass } from "@effex/core/contracts";
import type {
  MessagingEventContext,
  MessagingModuleOptions,
  MessagingRecord,
} from "../types/messaging.js";

const retryDispatch = Effect.retry({
  times: 3,
  schedule: Schedule.exponential("100 millis").pipe(Schedule.jittered),
});
const initialMetadata = Schedule.CurrentMetadata.defaultValue();

function retryFailedDispatch(
  effect: Effect.Effect<unknown, unknown>,
  error: unknown,
): Effect.Effect<unknown, unknown> {
  let first = true;
  return Effect.suspend(() => {
    if (first) {
      first = false;
      return Effect.fail(error);
    }
    return effect;
  }).pipe(retryDispatch);
}

export function dispatchMessage(
  bus: EventBus,
  module: ModuleClass,
  options: MessagingModuleOptions,
): (record: MessagingRecord) => Effect.Effect<void, unknown> {
  const decode = options.codec.decode.bind(options.codec);
  const dispatch = bus.prepareMessageDispatch<MessagingEventContext>(options.handlers, {
    source: "messaging",
    module,
  });
  return (record) =>
    Effect.gen(function* () {
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      const message = yield* Effect.try({
        try: () => decode(record.value),
        catch: (error) => error,
      });
      const effect = dispatch(message, (store) => ({
        input: message,
        message,
        record,
        store,
        result: undefined,
      }));
      yield* effect.pipe(
        Effect.provideService(Schedule.CurrentMetadata, initialMetadata),
        Effect.catch((error) => retryFailedDispatch(effect, error)),
      );
    });
}
