import type { Class, ModuleClass, Token } from "@efkit/core/contracts";
import type { EventKey } from "@efkit/events";
import type * as Effect from "effect/Effect";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type * as HttpServerResponse from "effect/http/HttpServerResponse";
import type * as Scope from "effect/Scope";
import type { httpFeatures } from "../http/options.js";
import type { ResponseHeaders } from "../middleware/response-headers.js";
import type { BodyParsers } from "../payload/read-body.js";
import type { HttpEndpoint, HttpUse, RegisteredHttpRoute } from "./http.js";
import type { HttpPayloadOptions } from "./payload.js";

export type OwnedEndpoint = HttpEndpoint & { readonly owner: ModuleClass };

export type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

/** What HttpModule decides at init and keeps on its instance until start serves it. */
export interface HttpPlan {
  readonly routes: readonly RegisteredHttpRoute[];
  readonly endpoints: readonly OwnedEndpoint[];
  readonly features: ReturnType<typeof httpFeatures>;
  /** The application's and the modules' response headers, if any are configured. */
  readonly headers: ResponseHeaders | undefined;
  /** The use that registers the manual `routes` service, if any. */
  readonly manual: HttpUse | undefined;
  readonly staticOwner: ModuleClass | undefined;
  readonly requestEvent: EventKey | undefined;
  readonly root: ModuleClass;
  readonly payloads: ReadonlyMap<Class, HttpPayloadOptions>;
  /** Body parser providers each routed payload resolves at start. */
  readonly parsers: readonly { readonly handler: Class; readonly token: Token<BodyParsers> }[];
}
