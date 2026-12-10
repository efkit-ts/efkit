import type { CloudEvent } from "@efkit/events";
import type { MessagingCodec } from "@efkit/utils";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { CloudEventCodec, eventPrefixFromConfig } from "@efkit/events";
import { Effect } from "effect";
import type {
  MessagingClient,
  MessagingPublication,
  MessagingPublish,
} from "../types/messaging.js";

/**
 * The standard outbound facade for a messaging transport: validates the destination, wraps the
 * publication in a CloudEvents 1.0 envelope, encodes it with the codec, and hands the record to the
 * transport's raw `publish`.
 *
 * The envelope's `type` is `<prefix>.messaging.<type>`. The prefix is the application's own
 * (`com.<app.name>`, read from the application config when the event is published), so a publisher
 * names only the event. `id` and `time` are minted per publication. A publication made while an
 * event is being handled continues that event's chain: it carries its `correlationid` and names it
 * as the cause, unless the publication sets them.
 *
 * @param source The CloudEvents `source` of a publication that names none.
 */
export function messagingClient<Channels extends object = Record<string, unknown>>(
  publish: MessagingPublish,
  codec: MessagingCodec,
  source = "efkit",
): MessagingClient<Channels> {
  if (typeof codec?.encode !== "function") {
    throw new TypeError("Messaging codec must provide encode and decode");
  }
  const encode = codec.encode.bind(codec);
  return {
    publish: (message: MessagingPublication<Channels>) =>
      Effect.gen(function* () {
        const prefix = yield* eventPrefixFromConfig;
        const parent = (
          (yield* CurrentLifecycleContext) as { readonly event?: CloudEvent } | undefined
        )?.event;
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        const value = yield* Effect.try({
          try: () => {
            if (typeof message.destination !== "string" || !message.destination.trim()) {
              throw new TypeError("Message destination must be a nonempty string");
            }
            const envelope = CloudEventCodec.create(
              {
                eventName: `messaging:${message.type}`,
                data: message.data,
                source: message.source,
                correlationid: message.correlationid ?? parent?.correlationid,
                causationid: message.causationid ?? parent?.id,
              },
              prefix,
              source,
            );
            const encoded = encode(CloudEventCodec.toWire(envelope));
            if (
              encoded !== null &&
              typeof encoded !== "string" &&
              !(encoded instanceof Uint8Array)
            ) {
              throw new TypeError("Messaging codec must encode text, bytes or null");
            }
            return encoded;
          },
          catch: (error) => error,
        });
        return yield* publish({
          destination: message.destination,
          value,
          ...(message.key === undefined ? {} : { key: message.key }),
          ...(message.headers === undefined ? {} : { headers: message.headers }),
        });
      }),
  };
}
