import type { EventContext } from "@effex/events";
import type { HttpServerRequest } from "effect/http";
import type { HttpPayload, HttpPayloadOptions } from "./payload.js";

export interface HttpEventContext<P = unknown> extends EventContext<
  HttpServerRequest.HttpServerRequest,
  P
> {
  readonly request: HttpServerRequest.HttpServerRequest;
}

export interface HttpPayloadContext<P extends HttpPayloadOptions> extends HttpEventContext<
  HttpPayload<P>
> {
  payload: HttpPayload<P>;
}
