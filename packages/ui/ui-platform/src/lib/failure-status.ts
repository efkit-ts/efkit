import { HttpClientError, HttpServerError } from "effect/http";

/** The status an HTTP failure carries: a router miss, a request that cannot be read, a failed serve or upstream call. */
export function failureStatus(failure: unknown): number | undefined {
  if (failure instanceof HttpServerError.ServeError) {
    return 503;
  }
  if (HttpClientError.isHttpClientError(failure)) {
    return failure.response?.status;
  }
  if (!HttpServerError.isHttpServerError(failure)) {
    return undefined;
  }
  switch (failure.reason._tag) {
    case "RouteNotFound":
      return 404;
    case "RequestParseError":
      return failure.reason.reason === "BodyTooLarge" ? 413 : 400;
    default:
      return 500;
  }
}
