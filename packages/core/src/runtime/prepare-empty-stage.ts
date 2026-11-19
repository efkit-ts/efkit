import { Effect, LogLevel, Tracer } from "effect";
import { prepareStage } from "./prepare-stage.js";

export function prepareEmptyStage(name: string, stage: string): Effect.Effect<void> {
  const observed = prepareStage(name, stage)(Effect.void);
  return Effect.withFiber((fiber) => {
    const logsDisabled = LogLevel.isGreaterThan(fiber.cache.minimumLogLevel, "Debug");
    const tracer = fiber.getRef(Tracer.Tracer);
    const tracesDisabled = !fiber.cache.tracerEnabled || tracer === Tracer.nativeTracer;
    return logsDisabled && tracesDisabled ? Effect.void : observed;
  });
}
