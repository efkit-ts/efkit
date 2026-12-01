import type { HandlerClass } from "@effex/events";
import type { HttpEndpoint } from "@effex/http";
import type { Effect, Schema } from "effect";
import { Effect as Fx } from "effect";
import { HttpServerResponse } from "effect/http";
import type { WsCodec } from "../types/ws.js";
import { serveConnection } from "./serve-connection.js";

/** The HTTP upgrade endpoint: upgrades the request to a socket and serves it. */
export function dispatchConnection(
  handlers: readonly HandlerClass[],
  codec: WsCodec,
  envelope?: Schema.Constraint,
): (
  ...args: Parameters<HttpEndpoint["dispatch"]>
) => Effect.Effect<HttpServerResponse.HttpServerResponse, unknown> {
  const serve = serveConnection(handlers, codec, envelope);
  return (request, bus, module) =>
    serve(bus, module, request.upgrade, request).pipe(Fx.as(HttpServerResponse.empty()));
}
