import type { ModuleClass } from "@efkit/core/contracts";
import type { CloudEvent, EventBus, HandlerClass } from "@efkit/events";
import type { HttpServerRequest } from "effect/http";
import type * as Socket from "effect/socket/Socket";
import { CloudEventCodec, parseEventType } from "@efkit/events";
import { prepareMessageRouting } from "@efkit/messaging";
import { Effect } from "effect";
import type { WsCodec, WsEventContext, WsFrame } from "../types/ws.js";

/** Per-frame processing state; `step` names the transport boundary in flight. */
export interface FrameProcessing {
  step: string;
  /** The received envelope, once decoded: an error report keeps it as its event. */
  envelope?: CloudEvent;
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
  /** The application's CloudEvents prefix; an inbound `type` must carry it. */
  prefix: string,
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
        // Codec decoding and CloudEvents envelope validation are transport
        // boundaries before matching; a malformed envelope reaches the error
        // handler as the original thrown value, like any other decode failure.
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        const envelope = yield* Effect.try({
          try: () => CloudEventCodec.decodeValue(decode(rawMessage)),
          catch: (error) => error,
        });
        // An event for another application, or for another transport, is not ours.
        const type = parseEventType(envelope.type);
        if (type?.prefix !== prefix || type.namespace !== "ws") {
          throw new TypeError(
            `CloudEvents type "${envelope.type}" is not a WebSocket event of "${prefix}"`,
          );
        }
        const { event: internal, options: tracing } = CloudEventCodec.toDispatch(envelope);
        processing.step = "ws.dispatch";
        processing.envelope = envelope;
        const result = yield* bus.dispatchMessageContextEffect<
          WsEventContext & { processing: FrameProcessing }
        >(
          route(type.event),
          handlers,
          (store) => {
            // `input`, `message` and `payload` are the CloudEvents `data`.
            return {
              input: internal.input,
              message: internal.input,
              payload: internal.input,
              ...(frame.request && { request: frame.request }),
              socket: frame.socket,
              rawMessage,
              processing,
              store,
              result: undefined,
            };
          },
          { ...tracing, module },
        );
        if (result === undefined) {
          return undefined;
        }
        processing.step = "ws.encode";
        // A reply is an outbound event: the handler's result is the CloudEvents
        // `data`; it continues the inbound envelope's chain and names that envelope its cause.
        // The reply names the same event as the request, in the `ws` namespace.
        const reply = CloudEventCodec.create(
          {
            eventName: `ws:${type.event}.reply`,
            data: result,
            correlationid: envelope.correlationid ?? envelope.id,
            causationid: envelope.id,
          },
          prefix,
          "ws",
        );
        const encoded = encode(reply);
        if (typeof encoded !== "string" && !(encoded instanceof Uint8Array)) {
          throw new TypeError("WebSocket codec must encode text or bytes");
        }
        processing.step = "ws.dispatch";
        return encoded;
      });
    });
}
