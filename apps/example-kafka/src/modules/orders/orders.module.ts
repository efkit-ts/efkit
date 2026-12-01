import type { KafkaPublication, KafkaPublisher } from "@effex/client-kafka";
import type { ApplicationHookContext } from "@effex/core";
import { UseClient } from "@effex/client";
import { kafkaPublisher } from "@effex/client-kafka";
import { Module, UseLayer, createToken } from "@effex/core";
import { UseMessaging } from "@effex/messaging";
import { kafkaConsumer } from "@effex/messaging-kafka";
import { Kafka } from "kafkajs";
import { PublisherService } from "./infrastructure/services/publisher.service.js";
import { OrderCreatedHandler } from "./presentation/handlers/order-created.handlers.js";

const sharedKafka = createToken<Kafka>("sharedKafka");
const sharedInstance = new Kafka({
  brokers: (process.env["KAFKA_BROKERS"] ?? "127.0.0.1:9092").split(","),
});
const connection = process.env["KAFKA_DIRECT_INSTANCE"] === "1" ? sharedInstance : sharedKafka;
const orders =
  createToken<KafkaPublisher<KafkaPublication<{ eventName: string; name: string }>>>(
    "orders-client",
  );
const audit = createToken<KafkaPublisher>("audit-client");

@Module()
@UseLayer(sharedKafka, sharedInstance)
@UseClient({
  token: orders,
  client: kafkaPublisher({
    connection,
    codec: { encode: (payload: { eventName: string; name: string }) => JSON.stringify(payload) },
  }),
})
@UseClient({ token: audit, client: kafkaPublisher({ connection }) })
@UseLayer({
  token: PublisherService,
  inject: [orders, audit],
  useFactory: (
    orderClient: KafkaPublisher<KafkaPublication<{ eventName: string; name: string }>>,
    auditClient: KafkaPublisher,
  ) => new PublisherService(orderClient, auditClient),
})
@UseMessaging({
  server: kafkaConsumer({
    connection,
    groupId: process.env["KAFKA_GROUP"] ?? "effex-example",
    topics: ["effex-orders"],
    fromBeginning: true,
  }),
  handlers: [OrderCreatedHandler],
})
export class OrdersModule {
  onStartupReady(_config: unknown, context: ApplicationHookContext) {
    return context.get(PublisherService).publish("Ada");
  }
}
