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
  const dispatch = (message: unknown, parent: WsFrameContext) =>
    bus.dispatchOwnedChild<WsEventContext>(
      message,
      handlers,
      parent,
      (childStore) => {
        if (decodeEnvelope) {
          childStore.set(WsEnvelope.decoder, decodeEnvelope);
        }
        return {
          input: message,
          message,
          request: parent.request,
          socket: parent.socket,
          rawMessage: parent.rawMessage,
          store: childStore,
          result: undefined,
        };
      },
      { source: "ws", module },
    );
  return bus.prepareEvent<FrameContext>(
    frameEvent,
    {
      owner: module,
      before: [
        {
          name: "parse",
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
          return dispatch(context.processing.message, context);
        },
      },
      after: [
        {
          name: "return",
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
