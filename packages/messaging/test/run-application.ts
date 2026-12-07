import { Cause, Deferred, Effect, Exit, Fiber } from "effect";

export function runApplication(
  application: Effect.Effect<void, unknown>,
  done: Deferred.Deferred<void>,
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkScoped(application);
      const completed = yield* Effect.raceFirst(Deferred.await(done), Fiber.await(fiber));
      if (completed !== undefined) {
        if (Exit.isFailure(completed)) {
          return yield* Effect.failCause(completed.cause);
        }
        return yield* Effect.die(new Error("Application completed before the test body"));
      }
      yield* Fiber.interrupt(fiber);
      const exit = yield* Fiber.await(fiber);
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
        return yield* Effect.failCause(exit.cause);
      }
    }),
  );
}
