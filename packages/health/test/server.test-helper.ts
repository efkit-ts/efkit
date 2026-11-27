import type { ApplicationServices } from "@effex/app";
import type { ModuleClass } from "@effex/core/contracts";
import { createModuleApplication } from "@effex/app";
import { layer } from "@effex/http-uws";
import { Context, Effect, Layer } from "effect";
import { HttpServer } from "effect/http";

export function withServer(
  root: ModuleClass,
  use: (url: string, app: ApplicationServices) => Promise<void>,
) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const services = yield* Layer.build(layer({ port: 0 }));
      const server = Context.get(services, HttpServer.HttpServer);
      const app = yield* createModuleApplication(root).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
      );
      yield* Effect.promise(() => use(HttpServer.formatAddress(server.address), app));
    }).pipe(Effect.scoped),
  );
}
