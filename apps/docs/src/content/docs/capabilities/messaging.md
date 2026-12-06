---
title: Messaging consumers
description: Register message handlers and select a transport.
---

`@efkit/messaging` consumes messages through a `MessagingAdapter`. Declare
handlers with `@OnMessage` and register them with `UseMessaging`. An adapter
definition supplies its provider and token. Each registration dispatches only
to its own handlers.

Messages pass through `MessageLifecycle`: validation, the handler, and result
middleware. Each message runs in its own processing scope. A transport
acknowledgement follows successful processing and cleanup.

## Supported adapters

- **Kafka:** `kafka` from [`@efkit/messaging-kafka`](/api/messaging-kafka/).
- **Socket.IO:** `socketio` from
  [`@efkit/messaging-socketio`](/api/messaging-socketio/).
- **WebSocket:** `ws` from [`@efkit/messaging-ws`](/api/messaging-ws/), or
  its `UseWS` shorthand.

Pass the adapter to `UseMessaging`, or supply your own `MessagingAdapter`.

## Kafka

`@efkit/messaging-kafka` uses KafkaJS. Its consumer needs a connection, a group,
and topics. It stops and disconnects its consumer on release, but the KafkaJS
factory supplied by the application remains externally owned.

```ts
import { Module } from "@efkit/core";
import { OnMessage, UseMessaging } from "@efkit/messaging";
import { kafka, type KafkaMessagingEventContext } from "@efkit/messaging-kafka";
import { Kafka } from "kafkajs";

@OnMessage("created")
class OrderCreated {
  handle(context: KafkaMessagingEventContext) {
    console.log(context.record.topic, context.payload);
  }
}

const connection = new Kafka({ brokers: ["127.0.0.1:9092"] });

@Module()
@UseMessaging({
  adapter: kafka({ connection, groupId: "orders", topics: ["orders"] }),
  handlers: [OrderCreated],
})
class OrdersModule {}
```

Publish a JSON message with `eventName: "created"` to the `orders` topic to
select this handler.

`topics` selects the Kafka topics the consumer subscribes to. `@OnMessage`
selects an event within a decoded message, not a Kafka topic. For example,
the same `orders` topic can carry `{"eventName":"created"}` and
`{"eventName":"cancelled"}`, with a handler for each. The Kafka topic is
available as `context.record.topic` when the handler uses
`KafkaMessagingEventContext`. A topic name is not automatically used as the
event name; the message must provide its routing `eventName`.

Kafka delivery is at least once. A crash before offset commit can cause a
message to be delivered again, so handlers need an idempotency strategy. The
[Kafka example](https://github.com/efkit-ts/efkit/tree/main/apps/example-kafka)
uses a broker and demonstrates both consuming and publishing.

## Socket.IO

`@efkit/messaging-socketio` uses the official Socket.IO server. Without a
`port` option, the caller owns the server. With `port`, the adapter owns its
listener and closes it on shutdown:

```ts
import { Module } from "@efkit/core";
import { OnMessage, UseMessaging, type MessagingEventContext } from "@efkit/messaging";
import { socketio } from "@efkit/messaging-socketio";
import { Server } from "socket.io";

@OnMessage("hello")
class Hello {
  handle(context: MessagingEventContext) {
    console.log(context.message);
  }
}

@Module()
@UseMessaging({
  adapter: socketio({ connection: new Server(), port: 3003, events: ["hello"] }),
  handlers: [Hello],
})
class SocketModule {}
```

An official Socket.IO client can call `emitWithAck("hello", { name: "Ada" })`.
The handler receives a message shaped like
`{ eventName: "hello", data: { name: "Ada" } }`; successful processing
acknowledges `{ ok: true }`. The
[protocol example](https://github.com/efkit-ts/efkit/tree/main/apps/example-protocols)
uses a separate Socket.IO server.

## WebSocket

See the [WebSocket guide](/capabilities/websockets/) for a complete server
and browser client.

See the [`@efkit/messaging` reference](/api/messaging/) for registration.
For publishing, use [outbound clients](/capabilities/clients/).
