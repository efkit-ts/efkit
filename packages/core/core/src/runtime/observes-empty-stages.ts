import type * as Fiber from "effect/Fiber";
import * as LogLevel from "effect/LogLevel";
import * as Tracer from "effect/Tracer";

export function observesEmptyStages(cache: Fiber.Fiber.Cache): boolean {
  return (
    !LogLevel.isGreaterThan(cache.minimumLogLevel, "Debug") ||
    (cache.tracerEnabled && cache.tracer !== undefined && cache.tracer !== Tracer.nativeTracer)
  );
}
