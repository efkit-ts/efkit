import { Middleware, OnStage } from "@efkit/event-bus";
import { Headers, HttpClientRequest } from "effect/http";
import type { HttpCallContext } from "../types/http-internal.js";
import { UiHttpLifecycle } from "../events/http-lifecycle.js";
import { httpRequest } from "../services/http-request.js";

/** Parameters of the hidden envelope middleware: base URL and default headers. */
export interface HttpEnvelopeOptions {
  readonly baseUrl?: string | URL | undefined;
  readonly headers?: Headers.Input | undefined;
}

/** Applies the base URL to relative requests and merges default headers under request headers. */
@Middleware()
export class HttpEnvelopeMiddleware {
  @OnStage(UiHttpLifecycle, "envelope")
  envelope(context: HttpCallContext, options?: HttpEnvelopeOptions) {
    let request = context.request;
    if (options?.baseUrl !== undefined && !httpRequest.absolute(request.url)) {
      request = HttpClientRequest.prependUrl(request, String(options.baseUrl));
    }
    if (options?.headers !== undefined) {
      request = HttpClientRequest.setHeaders(
        request,
        Headers.merge(Headers.fromInput(options.headers), request.headers),
      );
    }
    context.request = request;
  }
}
