import type * as Context from "effect/Context";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Effect from "effect/Effect";
import * as HttpEffect from "effect/http/HttpEffect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

/**
 * Closes the connection of a response sent without reading its Fetch request's body. Bun keeps
 * such a connection open, and its graceful shutdown waits for it; Node closes it on its own.
 */
const closeUnread: HttpEffect.PreResponseHandler = (request, response) =>
  Effect.succeed(
    request.source instanceof globalThis.Request &&
      request.source.body !== null &&
      !request.source.bodyUsed
      ? HttpServerResponse.setHeader(response, "connection", "close")
      : response,
  );

/** Registers `closeUnread` only when the request carries a body that may remain unread. */
function appendUnreadClose(
  context: Context.Context<never>,
  request: HttpServerRequest.HttpServerRequest,
) {
  const source = request.source;
  if (source instanceof globalThis.Request && source.body !== null) {
    HttpEffect.appendPreResponseHandlerUnsafe(context, closeUnread);
  }
}

export const unreadBody = { closeUnread, appendUnreadClose } as const;
