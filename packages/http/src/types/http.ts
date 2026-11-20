import type { ModuleClass, ServiceClass, Token } from "@effex/core/contracts";
import type { HttpMethod, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { Effect } from "effect";
import type { ErrorHandlerOptions, EventBus, EventHandler, HandlerClass } from "@effex/events";
import type { HttpEventContext } from "./context.js";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";

export interface HttpEventHandler<
  C extends HttpEventContext = HttpEventContext,
  R = unknown,
> extends EventHandler<C, R> {}

export interface HttpRoute {
  readonly method: HttpMethod.HttpMethod;
  readonly path: HttpRouter.PathInput;
}

export interface HttpRouteDefinition extends HttpRoute {
  readonly event: symbol;
}

export interface HttpEndpoint extends HttpRoute {
  /** The capability reports its own failures, including failed upgrades. */
  readonly errorBoundary?: "endpoint";
  readonly dispatch: (
    request: HttpServerRequest.HttpServerRequest,
    bus: EventBus,
    module: ModuleClass,
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown>;
}

export interface RegisteredHttpRoute extends HttpRouteDefinition {
  readonly owner: ModuleClass;
  readonly handler: ServiceClass<HttpEventHandler>;
}

export interface HttpCorsOptions {
  readonly allowedOrigins?: readonly string[];
  readonly allowedMethods?: readonly string[];
  readonly allowedHeaders?: readonly string[];
  readonly exposedHeaders?: readonly string[];
  readonly maxAge?: number;
  readonly credentials?: boolean;
}

export interface HttpStaticOptions {
  readonly root: string;
  readonly prefix?: string;
  readonly index?: string;
  readonly spa?: boolean;
  readonly cacheControl?: string;
  readonly mimeTypes?: Readonly<Record<string, string>>;
}

export interface HttpRateLimitOptions {
  readonly limit: number;
  readonly windowMs: number;
}

export interface HttpModuleOptions {
  readonly bodyParser?: Readonly<Record<string, Token<BodyParser>>>;
  readonly server?: { readonly url: string };
  readonly cors?: HttpCorsOptions;
  readonly static?: HttpStaticOptions;
  readonly rateLimit?: HttpRateLimitOptions;
  readonly endpoints?: readonly HttpEndpoint[];
  readonly routes?: ServiceClass<{
    register(router: HttpRouter.HttpRouter): Effect.Effect<void>;
  }>;
}

export interface UseHttpOptions extends HttpModuleOptions, ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
  /** Skip the response-stage middleware check. The HTTP boundary still checks the response. */
  readonly responseValidation?: boolean;
}
