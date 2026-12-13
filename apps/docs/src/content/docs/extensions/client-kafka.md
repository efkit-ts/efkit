---
title: Kafka client
description: Publish to Kafka without installing a consumer.
---

Use `@efkit/client-kafka` with `@efkit/client` to publish without installing a
consumer. Its producer connects on first publish and disconnects when its
scope closes. The application-supplied KafkaJS factory remains externally
owned.

```ts
import { UseClient, type MessagingClient, type MessagingPublication } from "@efkit/client";
import { kafkaClient } from "@efkit/client-kafka";
import { createToken, Module, serviceKey } from "@efkit/core";
import { On, UseEvents } from "@efkit/events";
import { Kafka } from "kafkajs";

interface Topics {
  orders: { id: string };
}

const Orders = createToken<MessagingClient>("orders-client");

@On("publish-order")
class PublishOrder {
  *handle() {
    const client = yield* serviceKey(Orders);
    yield* client.publish({
      destination: "orders",
      type: "created",
      data: { id: "42" },
      key: "42",
      headers: { "x-region": "west" },
    } satisfies MessagingPublication<Topics>);
  }
}

@Module()
@UseClient({
  token: Orders,
  adapter: kafkaClient({ connection: new Kafka({ brokers: ["127.0.0.1:9092"] }) }),
})
@UseEvents({ handlers: [PublishOrder] })
class OrdersPublisherModule {}
```

Import the module and dispatch `publish-order` after the app starts.
`MessagingPublication<Topics>` checks this message's destination and `data`
shape at compile time. `key` and `headers` remain Kafka record fields. The
default JSON codec encodes `data` inside a CloudEvents 1.0 envelope. With the default
application name, `type: "created"` becomes `com.efkit.messaging.created`; a
consumer selects it with `@OnMessage("created")`.

The client generates `id` and `time`. Pass `source`, `correlationid`, or
`causationid` to supply those envelope values. By default, publishing while
handling an event continues its correlation and identifies it as the cause.
Provision the topic before sending. `kafkaClient` also takes `producer` options
for KafkaJS and a `codec` for the wire format.

When an application both consumes and publishes, `@efkit/messaging-kafka`
provides one adapter implementing both interfaces. Pass the adapter definition
to one decorator and its token to the other so they share the connection.
The [Kafka example](/examples/) shows both sides.

See the [`@efkit/client-kafka` reference](/api/client-kafka/).
