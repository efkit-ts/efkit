import { OnError } from "@effex/events";
import { HttpClientError, HttpServerError } from "effect/http";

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
    return OnError(
      (error) =>
        HttpServerError.isHttpServerError(error) ||
        HttpClientError.isHttpClientError(error) ||
        error instanceof HttpServerError.ServeError,
    );
  }
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new TypeError("OnHttpError requires an HTTP status code");
  }
  return OnError(
    (error) =>
      HttpServerError.isHttpServerError(error)
        ? serverStatus(error) === status
        : HttpClientError.isHttpClientError(error) && error.response?.status === status,
    "specific",
  );
}
