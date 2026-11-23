import type { Fiber } from "effect";
import { LogLevel, Tracer } from "effect";

export function observesEmptyStages(cache: Fiber.Fiber.Cache): boolean {
  return (
    !LogLevel.isGreaterThan(cache.minimumLogLevel, "Debug") ||
    (cache.tracerEnabled && cache.tracer !== undefined && cache.tracer !== Tracer.nativeTracer)
  );
}
