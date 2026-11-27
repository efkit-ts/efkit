import type { ClientDefinition } from "@effex/client";
import type { ProducerRecord } from "kafkajs";
import { Context, Effect } from "effect";
import { Kafka } from "kafkajs";
import { Buffer } from "node:buffer";
import type {
  KafkaPublisher,
  KafkaPublisherOptions,
  KafkaPublication,
  KafkaPayloadPublisherOptions,
} from "../types/kafka.js";

export function kafkaPublisher<T>(
  options: KafkaPayloadPublisherOptions<T>,
): ClientDefinition<KafkaPublisher<KafkaPublication<T>>>;
export function kafkaPublisher(options: KafkaPublisherOptions): ClientDefinition<KafkaPublisher>;
export function kafkaPublisher<T>(
  options: KafkaPublisherOptions | KafkaPayloadPublisherOptions<T>,
): ClientDefinition<KafkaPublisher<ProducerRecord | KafkaPublication<T>>> {
  const { connection } = options;
  const token =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (!token && !(connection instanceof Kafka)) {
    throw new TypeError("kafkaPublisher requires a Kafka driver instance or injection token");
  }
  return {
    inject: token ? [connection] : [],
    acquire: (injected: Kafka) =>
      Effect.gen(function* () {
        const kafka = token ? injected : (connection as Kafka);
        if (!(kafka instanceof Kafka)) {
          return yield* Effect.fail(
            // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            new TypeError("Kafka connection must be a Kafka driver instance"),
          );
        }
        const producer = kafka.producer(options.producer);
        yield* Effect.acquireRelease(Effect.succeed(producer), (child) =>
          Effect.orDie(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({ try: () => child.disconnect(), catch: (error) => error }),
          ),
        );
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        yield* Effect.tryPromise({ try: () => producer.connect(), catch: (error) => error });
        return {
          publish: (message) => {
            // Codec failures retain their original identity at this outbound boundary.
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            const publication = Effect.try({
              try: (): ProducerRecord => {
                if ("codec" in options && "payload" in message) {
                  const value = options.codec.encode(message.payload);
                  if (
                    value !== null &&
                    typeof value !== "string" &&
                    !(value instanceof Uint8Array)
                  ) {
                    throw new TypeError("Kafka publisher codec must encode text, bytes or null");
                  }
                  return {
                    topic: message.topic,
                    messages: [
                      {
                        value: value instanceof Uint8Array ? Buffer.from(value) : value,
                        ...(message.key !== undefined && { key: message.key }),
                      },
                    ],
                  };
                }
                if (!("messages" in message)) {
                  throw new TypeError("Kafka publication requires messages");
                }
                return message;
              },
              catch: (error) => error,
            });
            return Effect.flatMap(publication, (record) =>
              // @effect-diagnostics-next-line unknownInEffectCatch:off
              Effect.tryPromise({ try: () => producer.send(record), catch: (error) => error }),
            );
          },
        };
      }),
  };
}
