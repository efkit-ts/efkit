import type { ClientAdapter, ClientIntercept } from "@effex/client";
import type {
  MessageBytes,
  MessageHeaders,
  MessagingClient,
  MessagingCodec,
  MessagingPublish,
} from "@effex/messaging";
import type { IHeaders, Kafka, Producer } from "kafkajs";
import { JsonMessageCodec, interceptMessagingClient, messagingClient } from "@effex/messaging";
import { Effect } from "effect";
import { Buffer } from "node:buffer";
import type { KafkaClientAdapterOptions } from "../types/kafka.js";

function bytes(value: MessageBytes): string | Buffer | null {
  return value instanceof Uint8Array ? Buffer.from(value) : value;
}

function headers(values: MessageHeaders): IHeaders {
  const result: IHeaders = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || typeof value === "string") {
      result[key] = value;
    } else if (value instanceof Uint8Array) {
      result[key] = Buffer.from(value);
    } else {
      result[key] = value.map((item) => (typeof item === "string" ? item : Buffer.from(item)));
    }
  }
  return result;
}

/**
 * The publishing side of Kafka. The producer connects on the first publish and disconnects when
 * the adapter's scope closes, so an application that never publishes (`cli` mode) never connects.
 * `@effex/messaging-kafka` builds its adapter on this class, so both sides share one connection.
 */
export class KafkaClientAdapter implements ClientAdapter<MessagingClient> {
  #producer: Promise<Producer> | undefined;
  readonly codec: MessagingCodec;
  readonly client: MessagingClient;

  private constructor(
    private readonly kafka: Kafka,
    private readonly options: KafkaClientAdapterOptions,
  ) {
    this.codec = options.codec ?? JsonMessageCodec;
    this.client = messagingClient(this.#publish, this.codec);
  }

  intercept(call: ClientIntercept) {
    return interceptMessagingClient(this.client, call);
  }

  static make(kafka: Kafka, options: KafkaClientAdapterOptions = {}) {
    return Effect.acquireRelease(
      Effect.sync(() => new KafkaClientAdapter(kafka, options)),
      (adapter) => adapter.#close(),
    );
  }

  #connect() {
    const producer = this.kafka.producer(this.options.producer);
    return producer.connect().then(
      () => producer,
      async (error: unknown) => {
        this.#producer = undefined;
        await producer.disconnect().catch(() => undefined);
        throw error;
      },
    );
  }

  #close() {
    const pending = this.#producer;
    return Effect.orDie(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.tryPromise({
        try: async () => {
          const producer = await pending?.catch(() => undefined);
          await producer?.disconnect();
        },
        catch: (error) => error,
      }),
    );
  }

  readonly #publish: MessagingPublish = (message) =>
    // @effect-diagnostics-next-line unknownInEffectCatch:off
    Effect.tryPromise({
      try: async () => {
        this.#producer ??= this.#connect();
        const producer = await this.#producer;
        await producer.send({
          topic: message.destination,
          messages: [
            {
              value: bytes(message.value),
              ...(message.key === undefined ? {} : { key: bytes(message.key) }),
              ...(message.headers === undefined ? {} : { headers: headers(message.headers) }),
            },
          ],
        });
      },
      catch: (error) => error,
    });
}
