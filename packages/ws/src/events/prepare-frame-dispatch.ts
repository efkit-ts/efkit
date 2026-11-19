import { WsEnvelope } from "../middleware/envelope.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus } from "@effex/events";
import type { Schema } from "effect";
import type { UseWSOptions, WsCodec, WsEventContext, WsFrameContext } from "../types/ws.js";

interface FrameContext extends WsFrameContext {
  readonly processing: { step: string; message?: unknown };
}

const frameEvent = Symbol("WsFrame");

export function prepareFrameDispatch(
  bus: EventBus,
  module: ModuleClass,
  handlers: UseWSOptions["handlers"],
  codec: WsCodec,
  decodeEnvelope?: ReturnType<typeof Schema.decodeUnknownEffect<Schema.Constraint>>,
) {
  const decode = codec.decode.bind(codec);
  const encode = codec.encode.bind(codec);
  const dispatch = bus.prepareMessageDispatch<WsEventContext>(handlers, { source: "ws", module });
  return bus.prepareEvent<FrameContext>(
    frameEvent,
    {
      owner: module,
      handlerName: "WsFrame.handle",
      before: [
        {
          name: "parse",
          hookNames: ["codec.decode"],
          hooks: [
            (context) => {
              context.processing.step = "ws.decode";
              context.processing.message = decode(context.rawMessage);
              context.processing.step = "ws.dispatch";
            },
          ],
        },
      ],
      handler: {
        handle(context) {
          const message = context.processing.message;
          return dispatch(message, (store) => {
            if (decodeEnvelope) {
              store.set(WsEnvelope.decoder, decodeEnvelope);
            }
            return {
              input: message,
              message,
              request: context.request,
              socket: context.socket,
              rawMessage: context.rawMessage,
              store,
              result: undefined,
            };
          });
        },
      },
      after: [
        {
          name: "return",
          hookNames: ["codec.encode"],
          captureResult: true,
          hooks: [
            (context) => {
              if (context.result === undefined) {
                return;
              }
              context.processing.step = "ws.encode";
              const encoded = encode(context.result);
              if (typeof encoded !== "string" && !(encoded instanceof Uint8Array)) {
                throw new TypeError("WebSocket codec must encode text or bytes");
              }
              context.processing.step = "ws.dispatch";
              return encoded;
            },
          ],
        },
      ],
    },
    { source: "ws", module },
  );
}
