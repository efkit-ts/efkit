import type { MessagingCodec } from "@efkit/client";
import type { ModuleClass } from "@efkit/core/contracts";
import type { EventBus, HandlerClass } from "@efkit/events";
import { eventRoutingKey } from "@efkit/events";
import { Effect, Exit, Schema } from "effect";
import type { MessagingEventContext, MessagingRecord } from "../types/messaging.js";
import { MessagingEnvelope } from "../middleware/envelope.js";
import { prepareMessageRouting } from "./prepare-message-routing.js";

/** Per-record processing state; `step` names the transport boundary in flight. */
interface ProcessingState {
  step: string;
}

/**
 * Flat delivery topology: one admitted event per record. Codec decoding,
 * envelope normalization and handler selection run inside the same
 * operation that executes the selected lifecycle — one admission, context,
 * invocation ID, store and processing scope on one fiber. There is no
 * enclosing delivery event and therefore no parent context: handlers see a
 * single `MessagingEventContext` whose `payload` is the decoded message (or
 * the schema-parsed output when a payload middleware is attached).
 */
export function dispatchMessage(
  bus: EventBus,
  module: ModuleClass,
  options: {
    readonly codec: MessagingCodec;
    readonly envelope?: Schema.Constraint;
    readonly handlers: readonly HandlerClass[];
  },
): (record: MessagingRecord) => Effect.Effect<void, unknown> {
  const decode = options.codec.decode.bind(options.codec);
  const decodeEnvelope = options.envelope && Schema.decodeUnknownEffect(options.envelope);
  const select = options.handlers;
  const route = prepareMessageRouting(select);
  return (record) =>
    Effect.suspend(() => {
      const processing: ProcessingState = { step: "message.decode" };
      return Effect.gen(function* () {
        // Codec decoding is a transport boundary before matching; a failure
        // reaches the error handler as the original thrown value.
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        const message = yield* Effect.try({
          try: () => decode(record.value),
          catch: (error) => error,
        });
        processing.step = "message.dispatch";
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
        processing.step = "message.dispatch";
        yield* bus.dispatchMessageContextEffect<
          MessagingEventContext & { processing: ProcessingState }
        >(
          route(key),
          select,
          (store) => {
            if (decodeEnvelope !== undefined) {
              store.set(MessagingEnvelope.decoder, decodeEnvelope);
            }
            return {
              input: message,
              message,
              payload: message,
              record,
              processing,
              store,
              result: undefined,
            };
          },
          { source: "messaging", module },
        );
      }).pipe(
        Effect.asVoid,
        Effect.catchCause((cause) =>
          bus.reportError(cause, { source: "messaging", module, step: processing.step }),
        ),
      );
    });
}
