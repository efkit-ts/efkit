import type { MessagingCodec } from "@efkit/utils";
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
 * names only the event. `id` and `time` are minted per publication.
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
      Effect.flatMap(eventPrefixFromConfig, (prefix) =>
        Effect.flatMap(
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.try({
            try: () => {
              if (typeof message.destination !== "string" || !message.destination.trim()) {
                throw new TypeError("Message destination must be a nonempty string");
              }
              const envelope = CloudEventCodec.create(
                {
                  eventName: `messaging:${message.type}`,
                  data: message.data,
                  source: message.source,
                  correlationid: message.correlationid,
                },
                prefix,
                source,
              );
              const value = encode(CloudEventCodec.toWire(envelope));
              if (value !== null && typeof value !== "string" && !(value instanceof Uint8Array)) {
                throw new TypeError("Messaging codec must encode text, bytes or null");
              }
              return value;
            },
            catch: (error) => error,
          }),
          (value) =>
            publish({
              destination: message.destination,
              value,
              ...(message.key === undefined ? {} : { key: message.key }),
              ...(message.headers === undefined ? {} : { headers: message.headers }),
            }),
        ),
      ),
  };
}
