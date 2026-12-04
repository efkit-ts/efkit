import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, HandlerClass } from "@efkit/events";
import type { HttpServerRequest } from "effect/http";
import type * as Socket from "effect/socket/Socket";
import { eventRoutingKey } from "@efkit/events";
import { prepareMessageRouting } from "@efkit/messaging";
import { Effect, Exit, Schema } from "effect";
import type { WsCodec, WsEventContext, WsFrame } from "../types/ws.js";
import { WsEnvelope } from "../middleware/envelope.js";

/** Per-frame processing state; `step` names the transport boundary in flight. */
export interface FrameProcessing {
  step: string;
}

/** Connection-scoped data the flat frame dispatch reads; no event context is created yet. */
export interface FrameSource {
  readonly request?: HttpServerRequest.HttpServerRequest;
  readonly socket: Socket.Socket;
}

/**
 * Flat frame topology: one admitted event per inbound frame. Codec decoding,
 * envelope normalization and handler selection run inside the same operation
 * that executes the selected lifecycle — one admission, context, invocation
 * ID, store and processing scope on one fiber. There is no enclosing frame
 * event and no parent context; handlers see a single `WsEventContext` whose
 * `payload` is the decoded message (or schema-parsed output when a payload
 * middleware is attached). Reply encoding is transport work after the
 * lifecycle completes; the caller writes it after this effect finishes.
 */
export function prepareFrameDispatch(
  bus: EventBus,
  module: ModuleClass,
  handlers: readonly HandlerClass[],
  codec: WsCodec,
  decodeEnvelope?: ReturnType<typeof Schema.decodeUnknownEffect<Schema.Constraint>>,
): (
  rawMessage: WsFrame,
  frame: FrameSource,
  processing: FrameProcessing,
) => Effect.Effect<WsFrame | undefined, unknown> {
  const decode = codec.decode.bind(codec);
  const encode = codec.encode.bind(codec);
  const route = prepareMessageRouting(handlers);
  return (rawMessage, frame, processing) =>
    Effect.suspend(() => {
      processing.step = "ws.decode";
      return Effect.gen(function* () {
        // Codec decoding is a transport boundary before matching; a failure
        // reaches the error handler as the original thrown value.
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        const message = yield* Effect.try({
          try: () => decode(rawMessage),
          catch: (error) => error,
        });
        let key = eventRoutingKey(message);
        if (decodeEnvelope !== undefined) {
          // Envelopes may normalize the event name: derive the routing key
          // from the envelope when it decodes and names the event, else fall
          // back to the codec value and leave validation to the validate
          // stage. Never fail selection on envelope shape.
          const envelope = yield* Effect.exit(
            decodeEnvelope(message) as Effect.Effect<unknown, unknown>,
          );
          if (Exit.isSuccess(envelope)) {
            const routingKey = eventRoutingKey(envelope.value);
            if (typeof routingKey === "string") {
              key = routingKey;
            }
          }
        }
        processing.step = "ws.dispatch";
        const result = yield* bus.dispatchMessageContextEffect<
          WsEventContext & { processing: FrameProcessing }
        >(
          route(key),
          handlers,
          (store) => {
            if (decodeEnvelope !== undefined) {
              store.set(WsEnvelope.decoder, decodeEnvelope);
            }
            return {
              input: message,
              message,
              payload: message,
              ...(frame.request && { request: frame.request }),
              socket: frame.socket,
              rawMessage,
              processing,
              store,
              result: undefined,
            };
          },
          { source: "ws", module },
        );
        if (result === undefined) {
          return undefined;
        }
        processing.step = "ws.encode";
        const encoded = encode(result);
        if (typeof encoded !== "string" && !(encoded instanceof Uint8Array)) {
          throw new TypeError("WebSocket codec must encode text or bytes");
        }
        processing.step = "ws.dispatch";
        return encoded;
      });
    });
}
