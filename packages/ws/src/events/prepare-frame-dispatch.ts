import { Effect, Exit } from "effect";
import type { Schema } from "effect";
import { WsEnvelope } from "../middleware/envelope.js";
import { eventRoutingKey } from "@effex/events";
import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus } from "@effex/events";
import type { UseWSOptions, WsCodec, WsEventContext, WsFrameContext } from "../types/ws.js";

interface FrameContext extends WsFrameContext {
  readonly processing: { step: string; message?: unknown; key?: unknown };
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
  const dispatch = (key: unknown, message: unknown, parent: WsFrameContext) =>
    bus.dispatchOwnedChild<WsEventContext>(
      key,
      handlers,
      parent,
      (childStore) => {
        if (decodeEnvelope) {
          childStore.set(WsEnvelope.decoder, decodeEnvelope);
        }
        return {
          input: message,
          message,
          payload: message,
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
              const message = decode(context.rawMessage);
              if (!decodeEnvelope) {
                context.processing.step = "ws.dispatch";
                context.processing.message = message;
                return;
              }
              // Envelopes may normalize the event name: derive the routing key
              // from the envelope when it decodes and names the event, else
              // fall back to the codec value and leave validation to the
              // child's stage. Never fail selection on envelope shape.
              return Effect.exit(decodeEnvelope(message)).pipe(
                Effect.map((exit) => {
                  context.processing.step = "ws.dispatch";
                  context.processing.message = message;
                  const envelope = Exit.isSuccess(exit) ? exit.value : undefined;
                  const key = envelope === undefined ? undefined : eventRoutingKey(envelope);
                  if (typeof key === "string") {
                    context.processing.key = key;
                  }
                }),
              );
            },
          ],
        },
      ],
      handler: {
        handle(context) {
          const { message, key } = context.processing;
          return dispatch(key ?? eventRoutingKey(message), message, context);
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
