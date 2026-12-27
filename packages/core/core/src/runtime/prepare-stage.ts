import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as LogLevel from "effect/LogLevel";
import * as References from "effect/References";
import { CurrentLifecycle } from "../services/current-lifecycle.js";
import { prepareSpan } from "../tracing/prepare-span.js";
import { observesEmptyStages } from "./observes-empty-stages.js";

const started = Effect.logDebug("Lifecycle started");
const completed = Effect.logDebug("Lifecycle completed");
const interrupted = Effect.logDebug("Lifecycle interrupted");
const failed = Effect.logDebug("Lifecycle failed");

function exitDebugLog<A, E>(exit: Exit.Exit<A, E>): Effect.Effect<void> {
  if (Exit.isSuccess(exit)) {
    return completed;
  }
  if (Cause.hasInterruptsOnly(exit.cause)) {
    return interrupted;
  }
  return failed;
}

export function prepareStage(
  name: string,
  stage: string,
  observed?: boolean,
): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, CurrentLifecycle>> {
  const lifecycle = { name, stage };
  const info = Context.make(CurrentLifecycle, lifecycle);
  const trace = prepareSpan<Readonly<Record<string, unknown>>, CurrentLifecycle>(
    "efkit.lifecycle.stage",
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
  const fast = <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, Exclude<R, CurrentLifecycle>> =>
    Effect.catchCause(
      Effect.updateContext(effect, ((inherited: Context.Context<Exclude<R, CurrentLifecycle>>) => {
        const context = Context.add(
          Context.add(inherited as Context.Context<never>, CurrentLifecycle, lifecycle),
          References.CurrentLogAnnotations,
          {
            ...Context.get(inherited as Context.Context<never>, References.CurrentLogAnnotations),
            lifecycle: name,
            stage,
          },
        );
        return context as Context.Context<R>;
      }) as (
        context: Context.Context<Exclude<R, CurrentLifecycle>>,
      ) => Context.Context<R>) as Effect.Effect<A, E, Exclude<R, CurrentLifecycle>>,
      (cause) => Effect.failCause(Cause.annotate(cause, info)),
    );
  const full = <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, Exclude<R, CurrentLifecycle>> =>
    Effect.catchCause(
      trace(
        Effect.withFiber((fiber) =>
          LogLevel.isGreaterThan(fiber.cache.minimumLogLevel, "Debug")
            ? effect
            : Effect.andThen(started, Effect.onExit(effect, exitDebugLog)),
        ),
      ),
      (cause) => Effect.failCause(Cause.annotate(cause, info)),
    );
  if (observed === false) {
    return fast;
  }
  if (observed === true) {
    return full;
  }
  return (effect) =>
    Effect.withFiber((fiber) => (observesEmptyStages(fiber.cache) ? full(effect) : fast(effect)));
}
