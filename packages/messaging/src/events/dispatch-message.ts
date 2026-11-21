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
  const select = options.handlers;
  const dispatch = (message: unknown, parent: MessagingDeliveryContext) =>
    bus.dispatchOwnedChild<MessagingEventContext>(
      message,
      select,
      parent,
      (childStore) => {
        if (decodeEnvelope) {
          childStore.set(MessagingEnvelope.decoder, decodeEnvelope);
        }
        return {
          input: message,
          message,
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
              context.processing.message = decode(context.record.value);
              context.processing.step = "message.dispatch";
            },
          ],
        },
      ],
      handler: {
        handle(context) {
          return dispatch(context.processing.message, context);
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
