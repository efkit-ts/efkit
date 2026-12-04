import type { Token } from "@efkit/core/contracts";
import type { MessagingAdapterDefinition } from "@efkit/messaging";
import { UseModule } from "@efkit/core";
import { applyDecorators, createToken } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import { HttpModule } from "@efkit/http";
import { Layer, Schema } from "effect";
import type { UseWSOptions } from "../types/ws.js";
import { PlaintextCodec } from "../codecs/plaintext.js";
import { dispatchConnection } from "../events/dispatch-connection.js";
import { WsEnvelope } from "../middleware/envelope.js";
import { WsMiddlewareId } from "../middleware/ids.js";
import { WsAdapter } from "./ws-adapter.js";

/**
 * A WebSocket adapter served by an HTTP upgrade endpoint. `token` names it for injection; one is
 * generated when omitted.
 */
export function ws(
  options: Pick<UseWSOptions, "server" | "codec" | "envelope" | "connection">,
  token: Token<WsAdapter> = createToken<WsAdapter>("messaging/ws"),
): MessagingAdapterDefinition<WsAdapter> {
  if (!options?.server || typeof options.server.url !== "string") {
    throw new TypeError("WebSocket server must have a URL path");
  }
  if (
    options.codec !== undefined &&
    (typeof options.codec !== "object" ||
      options.codec === null ||
      typeof options.codec.decode !== "function" ||
      typeof options.codec.encode !== "function")
  ) {
    throw new TypeError("WebSocket codec must provide decode and encode functions");
  }
  if (options.envelope !== undefined && !Schema.isSchema(options.envelope)) {
    throw new TypeError("WebSocket envelope must be an Effect schema");
  }
  if (options.connection !== undefined && !Layer.isLayer(options.connection)) {
    throw new TypeError("WebSocket connection must be a Layer providing an HttpServer");
  }
  const codec = options.codec ?? PlaintextCodec;
  const definition = {
    token,
    provider: {
      token,
      inject: [],
      useFactory: () =>
        new WsAdapter({
          codec,
          ...(options.envelope && { envelope: options.envelope }),
          ...(options.connection && { connection: options.connection }),
        }),
    },
    channels: [options.server.url],
    ...(options.envelope && {
      envelope: options.envelope,
      envelopeMiddleware: { middleware: WsEnvelope, id: WsMiddlewareId.envelope },
    }),
  };
  if (options.connection) {
    return definition;
  }
  return {
    ...definition,
    mount: ({ handlers }) => {
      for (const handler of handlers) {
        if (!EventModule.getEvent(handler)) {
          throw new TypeError(`${handler.name} must declare a WebSocket message matcher`);
        }
      }
      const httpOptions = {
        endpoints: [
          {
            method: "GET" as const,
            path: options.server.url,
            errorBoundary: "endpoint" as const,
            dispatch: dispatchConnection(Object.freeze([...handlers]), codec, options.envelope),
          },
        ],
      };
      return applyDecorators(
        UseModule(HttpModule.configure(() => httpOptions)),
        ...(options.envelope
          ? [
              UseModule(
                EventModule.configure(() => ({
                  middleware: [{ middleware: WsEnvelope, id: WsMiddlewareId.envelope }],
                })),
              ),
            ]
          : []),
      );
    },
  };
}
