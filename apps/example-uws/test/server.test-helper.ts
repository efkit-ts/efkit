import type { ModuleContext } from "@efkit/core";
import type { ModuleClass } from "@efkit/core/extension";
import type { AppMiddlewareEntry } from "@efkit/events";
import { createApplication } from "@efkit/app";
import { layer } from "@efkit/http-uws";
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer } from "effect";
import { HttpServer } from "effect/http";

class TestBody extends Context.Service<
  TestBody,
  { readonly run: (module: ModuleContext) => Effect.Effect<void, unknown> }
>()("example-uws/test/body") {}

export class ServerTest {
  onApplicationExecute(module: ModuleContext) {
    return Effect.flatMap(TestBody, (body) => body.run(module));
  }

  static withServer(
    root: ModuleClass,
    use: (url: string, module: ModuleContext) => Promise<void>,
    middleware: readonly AppMiddlewareEntry[] = [],
    services: Context.Context<never> = Context.empty(),
  ) {
    return Effect.runPromise(
      Effect.gen(function* () {
        const listener = yield* Layer.build(layer({ port: 0 }));
        const server = Context.get(listener, HttpServer.HttpServer);
        const done = yield* Deferred.make<void>();
        const body = TestBody.of({
          run: (module) =>
            Effect.promise(() => use(HttpServer.formatAddress(server.address), module)).pipe(
              Effect.andThen(Deferred.succeed(done, undefined)),
              Effect.asVoid,
            ),
        });
        const app = yield* Effect.forkScoped(
          createApplication(root, { events: { middleware } }).pipe(
            Effect.provideContext(Context.add(services, TestBody, body)),
            Effect.provideService(HttpServer.HttpServer, server),
          ),
        );
        yield* Effect.raceFirst(Deferred.await(done), Fiber.await(app));
        yield* Fiber.interrupt(app);
        const exit = yield* Fiber.await(app);
        if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
          return yield* Effect.failCause(exit.cause);
        }
        if (!(yield* Deferred.isDone(done))) {
          return yield* Effect.die(new Error("Application stopped before the test completed"));
        }
      }).pipe(Effect.scoped),
    );
  }
}
