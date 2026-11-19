import { Clock, Context, Effect, Exit, References, Tracer } from "effect";

const noStack = () => undefined;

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
      return Effect.uninterruptibleMask((restore) =>
        Effect.flatMap(makeSpan, (span) => {
          const clock = fiber.getRef(Clock.Clock);
          const timing = fiber.getRef(References.TracerTimingEnabled);
          const frame: References.StackFrame = {
            name: span.name,
            stack: noStack,
            parent: fiber.cache.stackFrame,
          };
          const traced = Effect.updateContext(
            effect,
            (inherited: Context.Context<Exclude<R, P>>) => {
              let current = extend(inherited, local);
              if (services) {
                for (const [key, value] of services.mapUnsafe) {
                  current = Context.addUnsafe(current, key, value);
                }
              }
              return Context.add(
                Context.add(current, Tracer.ParentSpan, span),
                References.CurrentStackFrame,
                frame,
              ) as Context.Context<R>;
            },
          );
          return Effect.matchCauseEffect(restore(traced), {
            onSuccess: (value) => {
              span.end(timing ? clock.currentTimeNanosUnsafe() : 0n, Exit.void);
              return Effect.succeed(value);
            },
            onFailure: (cause) => {
              span.end(
                timing ? clock.currentTimeNanosUnsafe() : 0n,
                Exit.fail("Effex operation failed"),
              );
              return Effect.failCause(cause);
            },
          });
        }),
      );
    });
}
