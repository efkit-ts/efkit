import type { ServiceClass } from "@effex/core/contracts";
import type { HttpMethod, HttpRouter } from "effect/http";
import type { Effect } from "effect";
import type { EventHandler } from "@effex/events";
import type { HttpEventContext } from "./context.js";

export interface HttpRoute {
  readonly method: HttpMethod.HttpMethod;
  readonly path: HttpRouter.PathInput;
}

export interface HttpRouteDefinition extends HttpRoute {
  readonly event: symbol;
}

export interface RegisteredHttpRoute extends HttpRouteDefinition {
  readonly handler: ServiceClass<EventHandler<HttpEventContext>>;
}

export interface HttpModuleOptions {
  readonly routes?: ServiceClass<{
    register(router: HttpRouter.HttpRouter): Effect.Effect<void>;
  }>;
}
