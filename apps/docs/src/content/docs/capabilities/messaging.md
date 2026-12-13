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

## A custom adapter

`MessagingAdapter` is the inbound side of a transport:

```ts
import type { MessagingAdapter, MessagingRecord } from "@efkit/messaging";
import type { Effect, Scope } from "effect";

interface MessagingAdapter {
  readonly codec?: MessagingCodec;
  consume(
    dispatch: (record: MessagingRecord) => Effect.Effect<void>,
    reportError?: MessagingErrorReporter,
    context?: MessagingConsumeContext,
  ): Effect.Effect<Effect.Effect<void>, Scope.Scope>;
}
```

`consume` starts the listener: it delivers records to `dispatch` and runs
until its scope closes. A transport that also publishes implements
`ClientAdapter` on the same class, so both sides share one connection; see
[Outbound clients](/extensions/client/).

```ts
import { Module } from "@efkit/core";
import { OnMessage, UseMessaging } from "@efkit/messaging";

class StubAdapter {
  consume(dispatch: (record: MessagingRecord) => Effect.Effect<void>) {
    return Effect.acquireRelease(
      Effect.sync(() => subscribe((record) => dispatch(record))),
      (subscription) => Effect.promise(() => subscription.close()),
    );
  }
}

@Module()
@UseMessaging({ adapter: StubAdapter, handlers: [OrderCreated] })
class OrdersModule {}
```

See [Write your extension](/extensions/write-your-extension/) for how a
module resolves an adapter.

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

Messages are [CloudEvents](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md)
1.0 envelopes in structured mode. Publish a JSON envelope whose `type` is `com.efkit.messaging.created`
to the `orders` topic to select this handler. The `type` is `<prefix>.messaging.<event>`, where
`<prefix>` is `com.` followed by the application's `app.name` (`com.efkit` when it names none);
the handler declares only the event, `@OnMessage("created")`.

```json
{
  "specversion": "1.0",
  "id": "evt-1",
  "source": "orders:service",
  "type": "com.efkit.messaging.created",
  "time": "2026-12-09T08:42:00Z",
  "data": { "name": "Ada" }
}
```

The handler receives the envelope's `data` as `context.payload`; the envelope's `source` is
`context.event.source`. An envelope that is malformed, belongs to another application or names
another transport is a decode failure reported to the module's error handlers.

`topics` selects the Kafka topics the consumer subscribes to. `@OnMessage`
selects an event by the envelope's `type`, not a Kafka topic. For example,
the same `orders` topic can carry `com.efkit.messaging.created` and
`com.efkit.messaging.cancelled` events, with a handler for each. The Kafka topic is
available as `context.record.topic` when the handler uses
`KafkaMessagingEventContext`. A topic name is not automatically used as the
event name; the envelope must provide its `type`.

Kafka delivery is at least once. A crash before offset commit can cause a
message to be delivered again, so handlers need an idempotency strategy. The
[Kafka example](https://github.com/efkit-ts/efkit/tree/main/examples/example-kafka)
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
The adapter wraps the event in a CloudEvents envelope (`type` `com.efkit.messaging.hello`,
`source` `socketio`), so the handler receives `{ name: "Ada" }`; successful processing
acknowledges `{ ok: true }`. The
[protocol example](https://github.com/efkit-ts/efkit/tree/main/examples/example-protocols)
uses a separate Socket.IO server.

## WebSocket

See the [WebSocket guide](/capabilities/websockets/) for a complete server
and browser client.

See the [`@efkit/messaging` reference](/api/messaging/) for registration.
For publishing, add the [outbound clients extension](/extensions/client/).
