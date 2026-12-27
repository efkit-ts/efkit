import type { Token } from "@efkit/core/contracts";
import type { MessagingAdapterDefinition } from "@efkit/messaging";
import { UseModule } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import { HttpModule } from "@efkit/http";
import * as Layer from "effect/Layer";
import type { UseWSOptions } from "../types/ws.js";
import { JsonCodec } from "../codecs/json.js";
import { dispatchConnection } from "../events/dispatch-connection.js";
import { WsAdapter } from "./ws-adapter.js";
import { createWsHub } from "./ws-hub.js";

/**
 * A WebSocket adapter served by an HTTP upgrade endpoint. `token` names it for injection; one is
 * generated when omitted. Frames are CloudEvents 1.0 envelopes.
 */
export function ws(
  options: Pick<UseWSOptions, "server" | "codec" | "connection">,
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
  if (options.connection !== undefined && !Layer.isLayer(options.connection)) {
    throw new TypeError("WebSocket connection must be a Layer providing an HttpServer");
  }
  const codec = options.codec ?? JsonCodec;
  const hub = createWsHub(codec);
  const definition = {
    token,
    provider: {
      token,
      use: class extends WsAdapter {
        constructor() {
          super({
            codec,
            hub,
            ...(options.connection && { connection: options.connection }),
          });
        }
      },
    },
    channels: [options.server.url],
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
      return UseModule(
        HttpModule.configure({
          endpoints: [
            {
              method: "GET",
              path: options.server.url,
              errorBoundary: "endpoint",
              dispatch: dispatchConnection(Object.freeze([...handlers]), codec, hub),
            },
          ],
        }),
      );
    },
  };
}
