import type { EventContext } from "@efkit/event-bus";
import type { ApiRequest } from "@efkit/utils";
import type { HttpClientRequest, HttpClientResponse } from "effect/http";
import type { RawRequestOptions, ResponseParser } from "./types.js";

/** Internal lifecycle state of one UI HTTP client. */
export interface HttpState {
  readonly closed: boolean;
}

/** The context of one UI HTTP call, carried through the hidden EventBus lifecycle. */
export interface HttpCallContext<A = unknown, E = unknown> extends EventContext<
  ApiRequest<A, E> | RawRequestOptions
> {
  request: HttpClientRequest.HttpClientRequest;
  schema?: ResponseParser<unknown, unknown> | undefined;
  raw: boolean;
  response?: HttpClientResponse.HttpClientResponse | undefined;
  data?: A | undefined;
}
