import type { MessagingCodec } from "@effex/messaging";
import type { ProducerConfig } from "kafkajs";

export interface KafkaClientAdapterOptions {
  readonly producer?: ProducerConfig;
  /** The codec publications are encoded with. Defaults to JSON. */
  readonly codec?: MessagingCodec;
}
