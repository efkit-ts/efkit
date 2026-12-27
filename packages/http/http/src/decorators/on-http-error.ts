import type { HandlerClass } from "@efkit/events";
import { SetMetadata } from "@efkit/core/extension";
import { eventMetadata } from "@efkit/events";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpServerError from "effect/http/HttpServerError";
import { serverStatus } from "./server-status.js";

function isHttpFailure(input: unknown): boolean {
  return (
    HttpServerError.isHttpServerError(input) ||
    input instanceof HttpServerError.ServeError ||
    HttpClientError.isHttpClientError(input)
  );
}

function httpStatus(input: unknown): number | undefined {
  if (input instanceof HttpServerError.ServeError) {
    return 503;
  }
  if (HttpServerError.isHttpServerError(input)) {
    return serverStatus(input);
  }
  if (HttpClientError.isHttpClientError(input)) {
    return input.response?.status;
  }
  return undefined;
}

/**
 * Declare an HTTP error handler. `OnHttpError(status)` matches protocol
 * failures carrying that status (server or upstream); `OnHttpError()`
 * matches any HTTP protocol failure. Register it in `errorHandlers`; the
 * array order decides among handlers; a module without a match falls back to
 * the root module's list.
 */
export function OnHttpError(status?: number): (target: HandlerClass) => void {
  if (status !== undefined && (!Number.isInteger(status) || status < 100 || status > 599)) {
    throw new TypeError("OnHttpError requires an HTTP status code");
  }
  return SetMetadata(eventMetadata.errorMatch, {
    matches: (input: unknown) =>
      status === undefined ? isHttpFailure(input) : httpStatus(input) === status,
  });
}
