import type { Context } from "effect";
import { Deferred, Effect, Exit, Fiber, Predicate } from "effect";
import { CacheError } from "../errors/cache-error.js";

export function makeGate() {
  const drained = Deferred.makeUnsafe<void>();
  let closed = false;
  let admitted = 0;
  let pending = 0;
  const check = () => {
    if (closed && admitted === 0 && pending === 0) {
      Deferred.doneUnsafe(drained, Effect.void);
    }
  };
  const track = <A>(value: Promise<A>): Promise<A> => {
    const promise = Promise.resolve(value);
    pending++;
    promise.then(
      () => {
        pending--;
        check();
      },
      () => {
        pending--;
        check();
      },
    );
    return promise;
  };

  return {
    call: <A, E, R>(operation: Effect.Effect<A, E, R>): Effect.Effect<A, E | CacheError, R> =>
      Effect.uninterruptibleMask((restore) =>
        Effect.suspend<A, E | CacheError, R>(() => {
          if (closed) {
            return Effect.fail(
              new CacheError({ operation: "acquire", cause: new Error("Cache is closed") }),
            );
          }
          admitted++;
          return Effect.onExit(restore(operation), () =>
            Effect.sync(() => {
              admitted--;
              check();
            }),
          );
        }),
      ),
    promise: <A>(load: () => Promise<A>): Effect.Effect<A, unknown> =>
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.tryPromise({
        try: () => {
          const value = load();
          if (!Predicate.isPromise(value)) {
            throw new TypeError("Cache loader must return a Promise");
          }
          return track(value);
        },
        catch: (cause) => cause,
      }),
    mutation: <A, E, R>(effect: Effect.Effect<A, E, R>, context: Context.Context<R>) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.suspend(() => {
          pending++;
          let abandoned = false;
          let reported = false;
          let result: Exit.Exit<A, E> | undefined;
          const report = Effect.suspend(() => {
            if (!abandoned || !result || Exit.isSuccess(result) || reported) {
              return Effect.void;
            }
            reported = true;
            return Effect.setContext(
              Effect.logError("Cache mutation failed after its caller was interrupted"),
              context,
            );
          });
          const work = Effect.onExit(effect, (exit) =>
            Effect.ensuring(
              Effect.andThen(
                Effect.sync(() => {
                  result = exit;
                }),
                report,
              ),
              Effect.sync(() => {
                pending--;
                check();
              }),
            ),
          );
          return Effect.flatMap(Effect.setContext(Effect.forkDetach(work), context), (fiber) =>
            Effect.onInterrupt(restore(Fiber.join(fiber)), () =>
              Effect.andThen(
                Effect.sync(() => {
                  abandoned = true;
                }),
                report,
              ),
            ),
          );
        }),
      ),
    track,
    close: Effect.suspend(() => {
      closed = true;
      check();
      return Deferred.await(drained);
    }),
  };
}
