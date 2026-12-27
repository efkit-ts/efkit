import type { EventContext } from "@efkit/events";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type { HttpPayload, HttpPayloadOptions } from "./payload.js";

export interface RequestContext<P = unknown> extends EventContext<
  HttpServerRequest.HttpServerRequest,
  P
> {
  readonly request: HttpServerRequest.HttpServerRequest;
}

export interface RouteContext<P = unknown> extends RequestContext<P> {}

export type HttpEventContext<P = unknown> = RouteContext<P>;

export interface HttpPayloadContext<P extends HttpPayloadOptions> extends RouteContext<
  HttpPayload<P>
> {
  payload: HttpPayload<P>;
}
