import type * as Fiber from "effect/Fiber";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as References from "effect/References";
import * as Tracer from "effect/Tracer";
import { observesEmptyStages } from "../runtime/observes-empty-stages.js";

const noStack = () => undefined;

function spanTraced<A, E, R, P>(
  effect: Effect.Effect<A, E, R>,
  span: Tracer.Span,
  fiber: Fiber.Fiber<unknown, unknown>,
  overlay: (context: Context.Context<Exclude<R, P>>) => Context.Context<R>,
  restore: <A2, E2, R2>(effect: Effect.Effect<A2, E2, R2>) => Effect.Effect<A2, E2, R2>,
): Effect.Effect<A, E, Exclude<R, P>> {
  const clock = fiber.getRef(Clock.Clock);
  const timing = fiber.getRef(References.TracerTimingEnabled);
  const frame: References.StackFrame = {
    name: span.name,
    stack: noStack,
    parent: fiber.cache.stackFrame,
  };
  const traced = Effect.updateContext(
    effect,
    (inherited: Context.Context<Exclude<R, P>>) =>
      Context.add(
        Context.add(overlay(inherited), Tracer.ParentSpan, span),
        References.CurrentStackFrame,
        frame,
      ) as Context.Context<R>,
  );
  return Effect.matchCauseEffect(restore(traced), {
    onSuccess: (value) => {
      span.end(timing ? clock.currentTimeNanosUnsafe() : 0n, Exit.void);
      return Effect.succeed(value);
    },
    onFailure: (cause) => {
      span.end(timing ? clock.currentTimeNanosUnsafe() : 0n, Exit.fail("Efkit operation failed"));
      return Effect.failCause(cause);
    },
  });
}

export function prepareSpan<State, P = never>(
  name: string,
  state: (context: Context.Context<never>) => State,
  extend: <R>(context: Context.Context<R>, state: State) => Context.Context<R | P>,
) {
  const makeSpan = Effect.makeSpan(name);
  return <A, E, R>(
    effect: Effect.Effect<A, E, R>,
    services?: Context.Context<never>,
  ): Effect.Effect<A, E, Exclude<R, P>> =>
    Effect.withFiber((fiber) => {
      const local = state(fiber.context);
      const overlay = (inherited: Context.Context<Exclude<R, P>>) => {
        let current = extend(inherited, local);
        if (services) {
          for (const [key, value] of services.mapUnsafe) {
            current = Context.addUnsafe(current, key, value);
          }
        }
        return current;
      };
      // Neither debug logs nor an installed tracer observes the span: keep
      // providing the wrapper's services, but skip the span, the cache-keyed
      // context additions (which rebuild the fiber cache) and the
      // uninterruptible mask, following the observes-empty-stages precedent.
      if (!observesEmptyStages(fiber.cache)) {
        return Effect.updateContext(
          effect,
          overlay as (context: Context.Context<Exclude<R, P>>) => Context.Context<R>,
        ) as Effect.Effect<A, E, Exclude<R, P>>;
      }
      return Effect.uninterruptibleMask((restore) =>
        Effect.flatMap(makeSpan, (span) =>
          spanTraced(
            effect,
            span,
            fiber,
            overlay as (context: Context.Context<Exclude<R, P>>) => Context.Context<R>,
            restore,
          ),
        ),
      );
    });
}
