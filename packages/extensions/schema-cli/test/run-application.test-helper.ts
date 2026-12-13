import type { ApplicationOptions } from "@efkit/app";
import type { ModuleClass } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";

export const runApplication = Effect.fnUntraced(function* <E, R>(
  root: ModuleClass,
  body: Effect.Effect<void, E, R>,
  options?: ApplicationOptions,
) {
  const done = yield* Deferred.make<void>();
  @Module()
  @UseModule(root)
  class Root {
    onApplicationExecute() {
      return body.pipe(
        Effect.andThen(Deferred.succeed(done, undefined)),
        Effect.andThen(Effect.never),
      );
    }
  }
  yield* Effect.acquireRelease(
    Effect.forkChild(
      createApplication(Root, options).pipe(
        Effect.onExit(() => Deferred.succeed(done, undefined)),
        Effect.interruptible,
      ),
    ),
    Effect.fnUntraced(function* (fiber) {
      yield* Fiber.interrupt(fiber);
      const exit = yield* Fiber.await(fiber);
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
        return yield* Effect.failCause(exit.cause);
      }
    }, Effect.orDie),
  );
  yield* Deferred.await(done);
}, Effect.scoped);
