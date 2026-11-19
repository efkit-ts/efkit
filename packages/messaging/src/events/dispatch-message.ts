import { Effect, Schema } from "effect";
import { MessagingEnvelope } from "../middleware/envelope.js";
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
  readonly processing: { step: string; message?: unknown };
}

export function dispatchMessage(
  bus: EventBus,
  module: ModuleClass,
  options: MessagingModuleOptions,
): (record: MessagingRecord) => Effect.Effect<void, unknown> {
  const decode = options.codec.decode.bind(options.codec);
  const decodeEnvelope = options.envelope && Schema.decodeUnknownEffect(options.envelope);
  const dispatch = bus.prepareMessageDispatch<MessagingEventContext>(options.handlers, {
    source: "messaging",
    module,
  });
  const deliver = bus.prepareEvent<DeliveryContext>(
    deliveryEvent,
    {
      owner: module,
      handlerName: "Messaging.handle",
      before: [
        {
          name: "parse",
          hookNames: ["codec.decode"],
          hooks: [
            (context) => {
              context.processing.step = "message.decode";
              context.processing.message = decode(context.record.value);
              context.processing.step = "message.dispatch";
            },
          ],
        },
      ],
      handler: {
        handle(context) {
          const message = context.processing.message;
          return dispatch(message, (store) => {
            if (decodeEnvelope) {
              store.set(MessagingEnvelope.decoder, decodeEnvelope);
            }
            return { input: message, message, record: context.record, store, result: undefined };
          });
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
