import { Cause, Deferred, Effect, Exit, Fiber } from "effect";

export function runBackground(
  application: Effect.Effect<void, unknown>,
  done: Deferred.Deferred<void>,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkScoped(application);
      const completed = yield* Effect.raceFirst(
        Deferred.await(done).pipe(Effect.as(true)),
        Fiber.await(fiber).pipe(Effect.as(false)),
      );
      yield* Fiber.interrupt(fiber);
      const exit = yield* Fiber.await(fiber);
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
        return yield* Effect.failCause(exit.cause);
      }
      if (!completed) {
        return yield* Effect.die(new Error("Application exited before the test completed"));
      }
    }),
  );
}
