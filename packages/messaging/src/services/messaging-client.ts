import { Effect } from "effect";
import type {
  MessagingAdapter,
  MessagingClient,
  MessagingCodec,
  MessagingPublication,
} from "../types/messaging.js";

export function messagingClient<T>(
  adapter: MessagingAdapter,
  codec: MessagingCodec<T>,
): MessagingClient<T> {
  const encode = codec.encode.bind(codec);
  const publish = adapter.publish.bind(adapter);
  return {
    publish: (message: MessagingPublication<T>) =>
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
