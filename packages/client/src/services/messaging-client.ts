import { Effect } from "effect";
import type {
  MessagingClient,
  MessagingCodec,
  MessagingPublication,
  MessagingPublish,
} from "../types/messaging.js";

/**
 * The standard outbound facade for a messaging transport: validates the destination, encodes the
 * payload with the codec, and hands the record to the transport's raw `publish`.
 */
export function messagingClient<Channels extends object = Record<string, unknown>>(
  publish: MessagingPublish,
  codec: MessagingCodec,
): MessagingClient<Channels> {
  if (typeof codec?.encode !== "function") {
    throw new TypeError("Messaging codec must provide encode and decode");
  }
  const encode = codec.encode.bind(codec);
  return {
    publish: (message: MessagingPublication<Channels>) =>
      Effect.flatMap(
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        Effect.try({
          try: () => {
            if (typeof message.destination !== "string" || !message.destination.trim()) {
              throw new TypeError("Message destination must be a nonempty string");
            }
            const value = encode(message.payload);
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
  };
}
