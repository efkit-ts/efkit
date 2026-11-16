import { Module } from "@effex/core";
import { Effect } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import type { ModuleContribution, ServiceClass } from "@effex/core/contracts";

interface HttpOptions {
  readonly routes: ServiceClass<{
    register(router: HttpRouter.HttpRouter): Effect.Effect<void>;
  }>;
}

@Module()
export class HttpModule {
  static configure(options: readonly HttpOptions[]): ModuleContribution {
    const [option] = options;
    if (!option || options.length !== 1)
      throw new Error("Register HttpModule exactly once with its routes");
    return {
      executions: [
        {
          inject: [option.routes],
          execute: (routes: InstanceType<HttpOptions["routes"]>) =>
            Effect.scoped(
              Effect.gen(function* () {
                const router = yield* HttpRouter.make;
                yield* routes.register(router);
                yield* HttpServer.serveEffect(router.asHttpEffect());
                yield* HttpServer.logAddress;
                yield* Effect.never;
              }),
            ),
        },
      ],
    };
  }
}
