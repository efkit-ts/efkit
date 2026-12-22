import type { ApiRequest } from "@efkit/utils";
import { HttpBody, HttpClientRequest } from "effect/http";
import type { RawRequestOptions } from "../types/http.js";

const scheme = /^[a-zA-Z][a-zA-Z\d+.-]*:/;

function absolute(url: string): boolean {
  return scheme.test(url) || url.startsWith("//");
}

function withBody(
  request: HttpClientRequest.HttpClientRequest,
  body: unknown,
): HttpClientRequest.HttpClientRequest {
  if (body === undefined) {
    return request;
  }
  return HttpBody.isHttpBody(body)
    ? HttpClientRequest.setBody(request, body)
    : HttpClientRequest.bodyJsonUnsafe(request, body);
}

function fromApi(request: ApiRequest<unknown, unknown>): HttpClientRequest.HttpClientRequest {
  const prepared = HttpClientRequest.make(request.method)(
    request.url,
    request.headers === undefined ? {} : { headers: request.headers },
  );
  return withBody(prepared, request.body);
}

function fromRaw(options: RawRequestOptions): HttpClientRequest.HttpClientRequest {
  const prepared = HttpClientRequest.make(options.method)(options.url, {
    ...(options.headers === undefined ? {} : { headers: options.headers }),
    ...(options.query === undefined ? {} : { urlParams: options.query }),
  });
  return withBody(prepared, options.body);
}

function fromGet(
  url: string | URL,
  options?: HttpClientRequest.Options.NoUrl,
): HttpClientRequest.HttpClientRequest {
  return HttpClientRequest.get(url, options);
}

/** Helpers that turn API descriptors and raw options into Effect HTTP requests. */
export const httpRequest = { absolute, fromApi, fromRaw, fromGet };
