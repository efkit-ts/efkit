import type { Token } from "@effex/core/contracts";
import type { Effect } from "effect";
import type { Kafka, ProducerConfig, ProducerRecord, RecordMetadata } from "kafkajs";

export interface KafkaPublisher<Message = ProducerRecord> {
  publish(message: Message): Effect.Effect<readonly RecordMetadata[], unknown>;
}

export interface KafkaPublication<T> {
  readonly topic: string;
  readonly payload: T;
  readonly key?: string;
}

export interface KafkaPublisherCodec<T> {
  encode(payload: T): string | Uint8Array | null;
}

export interface KafkaPayloadPublisherOptions<T> extends KafkaPublisherOptions {
  readonly codec: KafkaPublisherCodec<T>;
}

export interface KafkaPublisherOptions {
  readonly connection: Kafka | Token<Kafka>;
  readonly producer?: ProducerConfig;
}
