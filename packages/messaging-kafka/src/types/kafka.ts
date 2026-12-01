import type { KafkaClientAdapterOptions } from "@effex/client-kafka";
import type { MessagingEventContext, MessagingRecord } from "@effex/messaging";
import type { Effect } from "effect";
import type { ConsumerConfig } from "kafkajs";

/** What the adapter needs beyond its connection. Set `groupId` and `topics` to consume; leave them unset to only publish. */
export interface KafkaAdapterOptions extends KafkaClientAdapterOptions {
  readonly groupId?: string;
  readonly topics?: readonly (string | RegExp)[];
  readonly fromBeginning?: boolean;
  readonly consumer?: Omit<ConsumerConfig, "groupId" | "retry"> & {
    readonly retry?: Omit<NonNullable<ConsumerConfig["retry"]>, "restartOnFailure">;
  };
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
