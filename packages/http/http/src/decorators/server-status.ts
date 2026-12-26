import * as HttpServerError from "effect/http/HttpServerError";

/** Resolve the protocol status carried by an HTTP failure (server or serve). */
export function serverStatus(input: unknown): number | undefined {
  if (input instanceof HttpServerError.ServeError) {
    return 503;
  }
  if (HttpServerError.isHttpServerError(input)) {
    switch (input.reason._tag) {
      case "RouteNotFound":
        return 404;
      case "RequestParseError":
        return input.reason.reason === "BodyTooLarge" ? 413 : 400;
      default:
        return 500;
    }
  }
  return undefined;
}
