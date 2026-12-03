import type { MessagingClient } from "@effex/client";
import type { ApplicationHookContext } from "@effex/core";
import { UseClient } from "@effex/client";
import { Module, UseLayer, createToken } from "@effex/core";
import { UseMessaging } from "@effex/messaging";
import { kafka } from "@effex/messaging-kafka";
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
  class OrdersModule {
    onStartupReady(_config: unknown, context: ApplicationHookContext) {
      return context.get(PublisherService).publish("Ada");
    }
  }
  return OrdersModule;
}
