import type { ModuleClass } from "@efkit/core/contracts";
import type { CloudEvent, EventBus, HandlerClass } from "@efkit/events";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type * as Socket from "effect/socket/Socket";
import { CloudEventCodec, parseEventPattern, parseEventType } from "@efkit/events";

type WsControlFrame =
  | {
      readonly efkit: "ws";
      readonly action: "subscribe" | "unsubscribe";
      readonly pattern: string;
    }
  | { readonly efkit: "ws"; readonly action: "ping" | "pong" };

function isControlFrame(value: unknown): value is WsControlFrame {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record.efkit !== "ws") {
    return false;
  }
  const action = record.action;
  if (action === "ping" || action === "pong") {
    return true;
  }
  if (action !== "subscribe" && action !== "unsubscribe") {
    throw new TypeError("WebSocket control frame must name subscribe, unsubscribe, ping or pong");
  }
  if (typeof record.pattern !== "string" || record.pattern.length === 0) {
    throw new TypeError("WebSocket subscription must name a pattern");
  }
  return true;
}
import { prepareMessageRouting } from "@efkit/messaging";
import * as Effect from "effect/Effect";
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
  /** The connection's subscription patterns, updated by its control frames. */
  subscriptions: Set<string>,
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
        const decoded = yield* Effect.try({
          try: () => decode(rawMessage),
          catch: (error) => error,
        });
        if (isControlFrame(decoded)) {
          processing.step = "ws.dispatch";
          if (decoded.action === "subscribe" || decoded.action === "unsubscribe") {
            parseEventPattern(decoded.pattern);
            if (decoded.action === "subscribe") {
              subscriptions.add(decoded.pattern);
            } else {
              subscriptions.delete(decoded.pattern);
            }
            return undefined;
          }
          if (decoded.action === "ping") {
            return encode({ efkit: "ws", action: "pong" });
          }
          return undefined;
        }
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        const envelope = yield* Effect.try({
          try: () => CloudEventCodec.decodeValue(decoded),
          catch: (error) => error,
        });
        // An event for another application is not ours; any other is routed by its event.
        const type = parseEventType(envelope.type, prefix);
        if (type === undefined) {
          throw new TypeError(`CloudEvents type "${envelope.type}" is not an event of "${prefix}"`);
        }
        const { event: internal, options: tracing } = CloudEventCodec.toDispatch(envelope, prefix);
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
