import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule, MessageLifecycle, UseMiddleware } from "@effex/events";
import { HttpModule } from "@effex/http";
import { Schema } from "effect";
import type { UseWSOptions } from "../types/ws.js";
import { PlaintextCodec } from "../codecs/plaintext.js";
import { dispatchConnection } from "../events/dispatch-connection.js";
import { WsEnvelope } from "../middleware/envelope.js";
import { WsMiddlewareId } from "../middleware/ids.js";

export function UseWS(options: UseWSOptions) {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("WebSocket handlers must be an array");
  }
  if (!options.server || typeof options.server.url !== "string") {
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
  for (const handler of options.handlers) {
    if (!EventModule.getEvent(handler)) {
      throw new TypeError(`${handler.name} must declare a WebSocket message matcher`);
    }
  }
  const handlers = Object.freeze([...options.handlers]);
  const codec = options.codec ?? PlaintextCodec;
  const { errorHandlers, defaultErrorHandler } = options;
  return applyDecorators(
    UseModule(HttpModule, {
      endpoints: [
        {
          method: "GET",
          path: options.server.url,
          errorBoundary: "endpoint",
          dispatch: dispatchConnection(handlers, codec, options.envelope),
        },
      ],
    }),
    UseModule(
      EventModule,
      {
        handlers,
        lifecycle: MessageLifecycle,
        ...(errorHandlers !== undefined && { errorHandlers }),
        ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
      },
      { shared: true },
    ),
    (target) => {
      if (
        options.envelope &&
        !EventModule.getMiddleware(target).some(({ middleware }) => middleware === WsEnvelope)
      ) {
        UseMiddleware(WsEnvelope, undefined, { id: WsMiddlewareId.envelope })(target);
      }
    },
  );
}
