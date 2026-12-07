import type { ApplicationOptions } from "@efkit/app";
import type { ModuleClass } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";

export const runApplication = Effect.fnUntraced(function* (
  root: ModuleClass,
  body: Effect.Effect<unknown, unknown>,
  options?: ApplicationOptions,
) {
  const done = yield* Deferred.make<void>();
  @Module()
  @UseModule(root)
  class TestRoot {
    onApplicationExecute() {
      return body.pipe(Effect.andThen(Deferred.succeed(done, undefined)));
    }
  }
  yield* Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const fiber = yield* createApplication(TestRoot, options).pipe(
        Effect.interruptible,
        Effect.forkScoped,
      );
      yield* restore(Effect.raceFirst(Deferred.await(done), Fiber.await(fiber))).pipe(
        Effect.onExit(() =>
          Effect.gen(function* () {
            yield* Fiber.interrupt(fiber);
            const exit = yield* Fiber.await(fiber);
            if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
              return yield* Effect.failCause(exit.cause);
            }
          }),
        ),
      );
    }),
  );
}, Effect.scoped);
