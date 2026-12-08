import type { ModuleClass } from "@efkit/core/contracts";
import { createApplication } from "@efkit/app";
import { layer } from "@efkit/http-uws";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { HttpServer } from "effect/http";

class TestBody extends Context.Service<
  TestBody,
  { readonly run: () => Effect.Effect<void, unknown> }
>()("rest/test/body") {}

export class ServerTest {
  onApplicationExecute() {
    return Effect.flatMap(TestBody, (body) => body.run());
  }

  static withServer(root: ModuleClass, use: (url: string) => Promise<void>) {
    return Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const services = yield* Layer.build(layer({ port: 0 }));
          const server = Context.get(services, HttpServer.HttpServer);
          const done = yield* Deferred.make<void, unknown>();
          const app = yield* Effect.forkScoped(
            createApplication(root).pipe(
              Effect.provideService(HttpServer.HttpServer, server),
              Effect.provideService(TestBody, {
                run: () =>
                  Effect.tryPromise(() => use(HttpServer.formatAddress(server.address))).pipe(
                    Effect.tap(() => Deferred.succeed(done, undefined)),
                    Effect.tapError((error) => Deferred.fail(done, error)),
                    Effect.asVoid,
                  ),
              }),
            ),
          );
          const outcome = yield* Effect.exit(
            Effect.raceFirst(Deferred.await(done), Fiber.await(app)),
          );
          yield* Fiber.interrupt(app);
          const exit = yield* Fiber.await(app);
          if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
            return yield* Effect.failCause(exit.cause);
          }
          yield* outcome;
          if (!(yield* Deferred.isDone(done))) {
            return yield* Effect.die(new Error("Application stopped before test completion"));
          }
        }),
      ),
    );
  }
}
