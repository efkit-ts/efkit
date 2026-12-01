import type { Class, ModuleClass, Token } from "@effex/core/contracts";
import type { EventKey } from "@effex/events";
import type { Effect, Scope } from "effect";
import type { HttpServerRequest, HttpServerResponse } from "effect/http";
import type { httpFeatures } from "../http/options.js";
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
  /** The use that registers the manual `routes` service, if any. */
  readonly manual: HttpUse | undefined;
  readonly staticOwner: ModuleClass | undefined;
  readonly requestEvent: EventKey | undefined;
  readonly root: ModuleClass;
  readonly payloads: ReadonlyMap<Class, HttpPayloadOptions>;
  /** Body parser providers each routed payload resolves at start. */
  readonly parsers: readonly { readonly handler: Class; readonly token: Token<BodyParsers> }[];
}
