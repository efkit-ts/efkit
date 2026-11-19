import { Cause, Context, Effect, LogLevel, References } from "effect";
import { CurrentLifecycle } from "../services/current-lifecycle.js";
import { prepareSpan } from "../tracing/prepare-span.js";
import { prepareTiming } from "./prepare-timing.js";

const started = Effect.logDebug("Lifecycle started");

export function prepareStage(
  name: string,
  stage: string,
): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, CurrentLifecycle>> {
  const lifecycle = { name, stage };
  const info = Context.make(CurrentLifecycle, lifecycle);
  const timing = prepareTiming("Lifecycle", {}, started);
  const trace = prepareSpan<Readonly<Record<string, unknown>>, CurrentLifecycle>(
    "effex.lifecycle.stage",
    (current) => ({
      ...Context.get(current, References.CurrentLogAnnotations),
      lifecycle: name,
      stage,
    }),
    (current, annotations) =>
      Context.add(
        Context.add(current, CurrentLifecycle, lifecycle),
        References.CurrentLogAnnotations,
        annotations,
      ),
  );
  return (effect) =>
    trace(
      Effect.withFiber((fiber) =>
        LogLevel.isGreaterThan(fiber.cache.minimumLogLevel, "Debug") ? effect : timing(effect),
      ),
    ).pipe(Effect.catchCause((cause) => Effect.failCause(Cause.annotate(cause, info))));
}
