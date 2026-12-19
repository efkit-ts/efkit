import type { HandlerClass } from "@efkit/events";
import type { HttpEndpoint } from "@efkit/http";
import type { Effect } from "effect";
import { Effect as Fx } from "effect";
import { HttpServerResponse } from "effect/http";
import type { WsCodec } from "../types/ws.js";
import { serveConnection } from "./serve-connection.js";

/** The HTTP upgrade endpoint: upgrades the request to a socket and serves it. */
export function dispatchConnection(
  handlers: readonly HandlerClass[],
  codec: WsCodec,
): (
  ...args: Parameters<HttpEndpoint["dispatch"]>
) => Effect.Effect<HttpServerResponse.HttpServerResponse, unknown> {
  const serve = serveConnection(handlers, codec);
  return (request, bus, module) =>
    serve(bus, module, request.upgrade, request).pipe(Fx.as(HttpServerResponse.empty()));
}
