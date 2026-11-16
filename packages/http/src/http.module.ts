import { Module } from "@effex/core";
import { EventBus, EventModule } from "@effex/events";
import { Effect } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { registerHandlers } from "./routing/register-handlers.js";
import { registeredRoutes } from "./routing/registered-routes.js";
import type { ModuleContribution, ModuleGraph } from "@effex/core/contracts";
import type { HttpModuleOptions } from "./types/http.js";

@Module({ deps: [EventModule] })
export class HttpModule {
  static configure(
    options: readonly (HttpModuleOptions | undefined)[],
    graph: ModuleGraph,
  ): ModuleContribution {
    const registrars = options.flatMap((option) => (option?.routes ? [option.routes] : []));
    if (registrars.length > 1)
      throw new Error("Register HttpModule with manual routes at most once");
    const routes = registeredRoutes(graph);
    const registrar = registrars[0];
    return {
      executions: [
        {
          inject: [EventBus, ...(registrar ? [registrar] : [])],
          execute: (
            bus: EventBus,
            manual?: InstanceType<NonNullable<HttpModuleOptions["routes"]>>,
          ) =>
            Effect.scoped(
              Effect.gen(function* () {
                const router = yield* HttpRouter.make;
                if (manual) yield* manual.register(router);
                yield* registerHandlers(router, bus, routes);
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
