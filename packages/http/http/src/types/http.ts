import type { ModuleClass, ModuleUse, ServiceClass, Token } from "@efkit/core/contracts";
import type {
  ErrorHandlerOptions,
  EventBus,
  EventHandler,
  HandlerClass,
  MiddlewareEntry,
} from "@efkit/events";
import type * as Effect from "effect/Effect";
import type * as HttpMethod from "effect/http/HttpMethod";
import type * as HttpRouter from "effect/http/HttpRouter";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type * as HttpServerResponse from "effect/http/HttpServerResponse";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { HttpEventContext } from "./context.js";

export interface HttpEventHandler<
  C extends HttpEventContext = HttpEventContext,
  R = unknown,
> extends EventHandler<C, R> {}

export interface HttpRoute {
  readonly method: HttpMethod.HttpMethod;
  readonly path: HttpRouter.PathInput;
}

interface HttpRouteDefinition extends HttpRoute {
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
  readonly static?: HttpStaticOptions | undefined;
  readonly rateLimit?: HttpRateLimitOptions;
  /**
   * Headers added to this module's own routes, endpoints and static files, over the application's
   * `http.headers`. A response keeps any header it already has; other modules do not inherit them.
   */
  readonly headers?: Readonly<Record<string, string>>;
  readonly endpoints?: readonly HttpEndpoint[];
  readonly routes?: ServiceClass<{
    register(router: HttpRouter.HttpRouter): Effect.Effect<void>;
  }>;
  /** Handlers this module serves as HTTP routes. Register them with EventModule as well. */
  readonly handlers?: readonly HandlerClass[];
  /** The request envelope handler `UseHttp` creates for this module. */
  readonly requestHandler?: HandlerClass;
}

/** One `@UseModule(HttpModule...)`: the module that used HttpModule and its options. */
export type HttpUse = ModuleUse<HttpModuleOptions>;

/** What `UseHttp` reads when it is decorated: the routes and their policy. */
export interface UseHttpRoutes extends ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
  /** Hooks to `HttpRequestLifecycle` stages for these routes. */
  readonly middleware?: readonly MiddlewareEntry[];
  /** Skip the response-stage middleware check. The HTTP boundary still checks the response. */
  readonly responseValidation?: boolean;
}

/** The server options `UseHttp` hands to `HttpModule`. */
export type HttpServerOptions = Omit<HttpModuleOptions, "handlers" | "requestHandler">;

/** The routes `UseHttp` takes as its static part. */
export type UseHttpOptions = UseHttpRoutes;
