import type { MountedMessagingServerDefinition } from "@effex/messaging";
import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import { HttpModule } from "@effex/http";
import { Schema } from "effect";
import type { UseWSOptions } from "../types/ws.js";
import { PlaintextCodec } from "../codecs/plaintext.js";
import { dispatchConnection } from "../events/dispatch-connection.js";
import { WsEnvelope } from "../middleware/envelope.js";
import { WsMiddlewareId } from "../middleware/ids.js";

export function ws(
  options: Pick<UseWSOptions, "server" | "codec" | "envelope">,
): MountedMessagingServerDefinition {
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
  const codec = options.codec ?? PlaintextCodec;
  return {
    channels: [options.server.url],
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
