import type { ApplicationHookContext } from "@effex/core";
import type { MessagingClient } from "@effex/messaging";
import { UseClient } from "@effex/client";
import { Module, UseLayer, createToken } from "@effex/core";
import { UseMessaging } from "@effex/messaging";
import { kafka } from "@effex/messaging-kafka";
import { Kafka } from "kafkajs";
import { PublisherService } from "./infrastructure/services/publisher.service.js";
import { OrderCreatedHandler } from "./presentation/handlers/order-created.handlers.js";

const sharedKafka = createToken<Kafka>("sharedKafka");
const sharedInstance = new Kafka({
  brokers: (process.env["KAFKA_BROKERS"] ?? "127.0.0.1:9092").split(","),
});
const connection = process.env["KAFKA_DIRECT_INSTANCE"] === "1" ? sharedInstance : sharedKafka;
const messages = createToken<MessagingClient>("messages");
const adapter = kafka({
  connection,
  groupId: process.env["KAFKA_GROUP"] ?? "effex-example",
  topics: ["effex-orders"],
  fromBeginning: true,
});

// One Kafka adapter: `UseMessaging` consumes through it and `UseClient` publishes through it.
@Module()
@UseLayer(sharedKafka, sharedInstance)
@UseMessaging({ adapter, handlers: [OrderCreatedHandler] })
@UseClient({ token: messages, adapter: adapter.token })
@UseLayer({
  token: PublisherService,
  inject: [messages],
  useFactory: (client: MessagingClient) => new PublisherService(client),
})
export class OrdersModule {
  onStartupReady(_config: unknown, context: ApplicationHookContext) {
    return context.get(PublisherService).publish("Ada");
  }
}
