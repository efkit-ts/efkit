import type { MessagingEventContext, MessagingRecord } from "@effex/messaging";
import type { Effect } from "effect";
import type { ConsumerConfig, KafkaConfig, ProducerConfig } from "kafkajs";

export interface KafkaMessagingOptions {
  readonly kafka: KafkaConfig;
  readonly producer?: ProducerConfig;
  readonly consumer: Omit<ConsumerConfig, "retry"> & {
    readonly retry?: Omit<NonNullable<ConsumerConfig["retry"]>, "restartOnFailure">;
  };
  readonly topics: readonly (string | RegExp)[];
  readonly fromBeginning?: boolean;
}

export interface KafkaMessagingRecord extends MessagingRecord {
  readonly topic: string;
  readonly partition: number;
  readonly offset: string;
  readonly timestamp: string;
  readonly heartbeat: Effect.Effect<void, unknown>;
}

export interface KafkaMessagingEventContext<T = unknown> extends MessagingEventContext<
  T,
  KafkaMessagingRecord
> {}
