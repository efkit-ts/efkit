import { Effect, Exit, Schema } from "effect";
import { MessagingEnvelope } from "../middleware/envelope.js";
import { eventRoutingKey } from "@effex/events";
import type { EventBus } from "@effex/events";
import type { ModuleClass } from "@effex/core/contracts";
import type {
  MessagingDeliveryContext,
  MessagingEventContext,
  MessagingModuleOptions,
  MessagingRecord,
} from "../types/messaging.js";

const deliveryEvent = Symbol("Messaging");

interface DeliveryContext extends MessagingDeliveryContext {
  readonly processing: { step: string; message?: unknown; key?: unknown };
}

export function dispatchMessage(
  bus: EventBus,
  module: ModuleClass,
  options: MessagingModuleOptions,
): (record: MessagingRecord) => Effect.Effect<void, unknown> {
  const decode = options.codec.decode.bind(options.codec);
  const decodeEnvelope = options.envelope && Schema.decodeUnknownEffect(options.envelope);
  const select = options.handlers;
  const dispatch = (key: unknown, message: unknown, parent: MessagingDeliveryContext) =>
    bus.dispatchOwnedChild<MessagingEventContext>(
      key,
      select,
      parent,
      (childStore) => {
        if (decodeEnvelope) {
          childStore.set(MessagingEnvelope.decoder, decodeEnvelope);
        }
        return {
          input: message,
          message,
          payload: message,
          record: parent.record,
          store: childStore,
          result: undefined,
        };
      },
      { source: "messaging", module },
    );
  const deliver = bus.prepareEvent<DeliveryContext>(
    deliveryEvent,
    {
      owner: module,
      before: [
        {
          name: "parse",
          hooks: [
            (context) => {
              context.processing.step = "message.decode";
              const message = decode(context.record.value);
              if (!decodeEnvelope) {
                context.processing.step = "message.dispatch";
                context.processing.message = message;
                return;
              }
              // Envelopes may normalize the event name: derive the routing key
              // from the envelope when it decodes and names the event, else
              // fall back to the codec value and leave validation to the
              // child's stage. Never fail selection on envelope shape.
              return Effect.exit(decodeEnvelope(message)).pipe(
                Effect.map((exit) => {
                  context.processing.step = "message.dispatch";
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
      after: [],
    },
    { source: "messaging", module },
  );
  return (record) =>
    Effect.suspend(() => {
      const processing = { step: "message.dispatch" };
      return deliver((store) => ({
        input: record,
        record,
        processing,
        store,
        result: undefined,
      })).pipe(
        Effect.asVoid,
        Effect.catchCause((cause) =>
          bus.reportError(cause, { source: "messaging", module, step: processing.step }),
        ),
      );
    });
}
