import type { ModuleClass } from "@efkit/core/contracts";
import type { CloudEvent, EventBus, HandlerClass } from "@efkit/events";
import type { MessagingCodec } from "@efkit/utils";
import { CloudEventCodec, parseEventType } from "@efkit/events";
import * as Effect from "effect/Effect";
import type { MessagingEventContext, MessagingRecord } from "../types/messaging.js";
import { prepareMessageRouting } from "./prepare-message-routing.js";

/** Per-record processing state; `step` names the transport boundary in flight. */
interface ProcessingState {
  step: string;
  /** The received envelope, once decoded: an error report keeps it as its event. */
  envelope?: CloudEvent;
}

/**
 * Flat delivery topology: one admitted event per record. The message is a
 * structured-mode CloudEvents 1.0 envelope: the transport codec decodes it and
 * the envelope is validated once, at this boundary. Its `type` selects the
 * handler and its `data` is the payload; `source`, `correlationid` and
 * `causationid` carry into the dispatch metadata. Codec decoding, envelope
 * validation and handler selection run inside the same operation that
 * executes the selected lifecycle — one admission, context, invocation ID,
 * store and processing scope on one fiber. There is no enclosing delivery
 * event and therefore no parent context.
 */
export function dispatchMessage(
  bus: EventBus,
  module: ModuleClass,
  options: {
    readonly codec: MessagingCodec;
    readonly handlers: readonly HandlerClass[];
    /** The application's CloudEvents prefix; an inbound `type` must carry it. */
    readonly prefix: string;
  },
): (record: MessagingRecord) => Effect.Effect<void, unknown> {
  const decode = options.codec.decode.bind(options.codec);
  const select = options.handlers;
  const route = prepareMessageRouting(select);
  return (record) =>
    Effect.suspend(() => {
      const processing: ProcessingState = { step: "message.decode" };
      return Effect.gen(function* () {
        // Codec decoding and envelope validation are transport boundaries
        // before matching; a malformed envelope reaches the error handler as
        // the original thrown value, like any other decode failure.
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        const envelope = yield* Effect.try({
          try: () => CloudEventCodec.decodeValue(decode(record.value)),
          catch: (error) => error,
        });
        // An event for another application is not ours; any other is routed by its event.
        const type = parseEventType(envelope.type, options.prefix);
        if (type === undefined) {
          throw new TypeError(
            `CloudEvents type "${envelope.type}" is not an event of "${options.prefix}"`,
          );
        }
        const { event: internal, options: tracing } = CloudEventCodec.toDispatch(
          envelope,
          options.prefix,
        );
        // From here the failure belongs to the event: report it with the envelope's source.
        processing.step = "message.dispatch";
        processing.envelope = envelope;
        yield* bus.dispatchMessageContextEffect<
          MessagingEventContext & { processing: ProcessingState }
        >(
          // The event name is the routing key: each handler declares whether it
          // is namespaced (`@OnMessage("x")` is `messaging:x`; a plain `@On("x")` is `x`).
          route(type.event),
          select,
          (store) => {
            // `input`, `message` and `payload` are the CloudEvents `data`: a
            // payload model validates the data, never the envelope around it.
            return {
              input: internal.input,
              message: internal.input,
              payload: internal.input,
              record,
              processing,
              store,
              result: undefined,
            };
          },
          { ...tracing, module },
        );
      }).pipe(
        Effect.asVoid,
        Effect.catchCause((cause) =>
          bus.reportError(cause, {
            source: "messaging",
            module,
            step: processing.step,
            ...(processing.envelope && { event: processing.envelope }),
          }),
        ),
      );
    });
}
