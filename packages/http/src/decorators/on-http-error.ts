import { OnError } from "@effex/events";
import { HttpClientError, HttpServerError } from "effect/http";

/** Map HTTP failure causes to their `error:http.<status>` routing identity. */
export function httpErrorName(error: unknown): string | undefined {
  if (HttpServerError.isHttpServerError(error)) {
    return `error:http.${serverStatus(error)}`;
  }
  if (HttpClientError.isHttpClientError(error)) {
    // Transport failures carry no upstream status; the `error:http.{status}`
    // pattern still catches them under their own identity.
    return `error:http.${error.response?.status ?? "transport"}`;
  }
  if (error instanceof HttpServerError.ServeError) {
    return "error:http.503";
  }
  return undefined;
}

function serverStatus(error: HttpServerError.HttpServerError): number {
  switch (error.reason._tag) {
    case "RouteNotFound":
      return 404;
    case "RequestParseError":
      return error.reason.reason === "BodyTooLarge" ? 413 : 400;
    case "InternalError":
    case "ResponseError":
      return 500;
  }
}

export function OnHttpError(status?: number) {
  if (status === undefined) {
    return OnError("http.{status}");
  }
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new TypeError("OnHttpError requires an HTTP status code");
  }
  return OnError(`http.${status}`, "specific");
}
