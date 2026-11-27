import type { Token } from "@effex/core/contracts";
import type { ConsumerServerDefinition, MessagingCodec } from "@effex/messaging";
import type { Schema } from "effect";
import type { ConsumerConfig } from "kafkajs";
import { JsonMessageCodec } from "@effex/messaging";
import { Context } from "effect";
import { Kafka } from "kafkajs";
import { KafkaMessagingAdapter } from "./kafka-messaging-adapter.js";

export interface KafkaConsumerOptions {
  readonly connection: Kafka | Token<Kafka>;
  readonly groupId: string;
  readonly consumer?: Omit<ConsumerConfig, "groupId">;
  readonly topics: readonly (string | RegExp)[];
  readonly fromBeginning?: boolean;
  readonly codec?: MessagingCodec;
  readonly envelope?: Schema.Constraint;
}

export function kafkaConsumer(options: KafkaConsumerOptions): ConsumerServerDefinition {
  const { connection } = options;
  const token =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if ((!token && !(connection instanceof Kafka)) || !options.groupId || !options.topics?.length) {
    throw new TypeError("kafkaConsumer requires a Kafka connection, groupId and topics");
  }
  return {
    channels: options.topics.map((topic) => (typeof topic === "string" ? topic : topic.source)),
    codec: options.codec ?? JsonMessageCodec,
    ...(options.envelope !== undefined && { envelope: options.envelope }),
    inject: token ? [connection] : [],
    acquire: (injected: Kafka) =>
      KafkaMessagingAdapter.makeConsumer(token ? injected : (connection as Kafka), options),
  };
}
