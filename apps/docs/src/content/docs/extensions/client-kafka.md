---
title: Kafka client
description: Publish to Kafka without installing a consumer.
---

Use `@efkit/client-kafka` with `@efkit/client` to publish without installing a
consumer. Its producer connects on first publish and disconnects when its
scope closes. The application-supplied KafkaJS factory remains externally
owned.

```ts
import { UseClient, type MessagingClient } from "@efkit/client";
import { kafkaClient } from "@efkit/client-kafka";
import { createToken, Module, serviceKey } from "@efkit/core";
import { On, UseEvents } from "@efkit/events";
import { Kafka } from "kafkajs";

const Orders = createToken<MessagingClient>("orders-client");

@On("publish-order")
class PublishOrder {
  *handle() {
    const client = yield* serviceKey(Orders);
    yield* client.publish({
      destination: "orders",
      type: "created",
      data: { id: "42" },
    });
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

Register and dispatch `publish-order` after the app starts. `destination` is
the Kafka topic. A publication is a CloudEvents 1.0 envelope: `type` names the event and `data`
is its payload, and the client adds the application prefix (`com.<app.name>`, `com.efkit` when
the application names none) and the `messaging` namespace, so the envelope's `type` is
`com.efkit.messaging.created`. The client generates `id` and `time`; pass `source` or
`correlationid` or `causationid` to set them. A publication made while an event is being handled
continues that event's chain: it carries its `correlationid` and names it the cause. The default JSON codec encodes the envelope; this publish-only
client does not create a topic or subscribe to one.

When an application both consumes and publishes, `@efkit/messaging-kafka`
provides one adapter implementing both interfaces. Pass the adapter definition
to one decorator and its token to the other so they share the connection.
The [Kafka example](https://github.com/efkit-ts/efkit/tree/main/examples/example-kafka)
shows both sides.

See the [`@efkit/client-kafka` reference](/api/client-kafka/).
