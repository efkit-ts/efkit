import type { MessagingClient } from "@efkit/client";
import type { ApplicationHookContext } from "@efkit/core";
import { UseClient } from "@efkit/client";
import { Module, UseLayer, createToken } from "@efkit/core";
import { UseMessaging } from "@efkit/messaging";
import { kafka } from "@efkit/messaging-kafka";
import { Kafka } from "kafkajs";
import { PublisherService } from "./infrastructure/services/publisher.service.js";
import { OrderCreatedHandler } from "./presentation/handlers/order-created.handlers.js";

export interface OrdersSettings {
  readonly brokers: readonly string[];
  readonly group: string;
  readonly directInstance: boolean;
}

export function createOrdersModule(settings: OrdersSettings) {
  const sharedKafka = createToken<Kafka>("sharedKafka");
  const sharedInstance = new Kafka({ brokers: [...settings.brokers] });
  const messages = createToken<MessagingClient>("messages");
  const adapter = kafka({
    connection: settings.directInstance ? sharedInstance : sharedKafka,
    groupId: settings.group,
    topics: ["efkit-orders"],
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
  class OrdersModule {
    onStartupReady(_config: unknown, context: ApplicationHookContext) {
      return context.get(PublisherService).publish("Ada");
    }
  }
  return OrdersModule;
}
