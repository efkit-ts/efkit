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

`@efkit/messaging-ws` mounts a WebSocket upgrade endpoint on an
upgrade-capable host HTTP server. The handler and client below exchange
[CloudEvents](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md) 1.0 frames,
as JSON text, at `/ws`.

### Server

```ts
import { Module } from "@efkit/core";
import { JsonCodec, OnMessage, UseWS, type WsEventContext } from "@efkit/messaging-ws";

@OnMessage("echo")
class Echo {
  handle(context: WsEventContext) {
    return { echoed: context.message };
  }
}

@Module()
@UseWS({ server: { url: "/ws" }, codec: JsonCodec, handlers: [Echo] })
export class AppModule {}
```

On Node, run the application with an HTTP server that supports upgrades,
such as uWebSockets.js:

```ts
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import * as UwsHttpServer from "@efkit/http-uws";
import { Effect } from "effect";
import { AppModule } from "./app.js";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([NodeServices.layer, UwsHttpServer.layer({ host: "127.0.0.1", port: 3000 })]),
  ),
);
```

In an Efkit project, install the HTTP transport and messaging packages:

```sh
pnpm add @efkit/client @efkit/http @efkit/http-uws @efkit/messaging @efkit/messaging-ws
```

The [HTTP tutorial](/get-started/first-http/) explains uWebSockets.js platform
requirements and pnpm's Git-dependency policy.

### Client

From a browser page that can connect to the server:

```js
const socket = new WebSocket("ws://127.0.0.1:3000/ws");
socket.addEventListener("open", () => {
  socket.send(
    JSON.stringify({
      specversion: "1.0",
      id: crypto.randomUUID(),
      source: "/browser",
      type: "com.efkit.ws.echo",
      time: new Date().toISOString(),
      data: { text: "Ada" },
    }),
  );
});
socket.addEventListener("message", (event) => {
  console.log(JSON.parse(event.data).data);
  socket.close();
});
```

The reply is an envelope too; its `data` is `{"echoed":{"text":"Ada"}}`. The envelope's `type`
selects the handler: it is `<prefix>.ws.<event>`, where `<prefix>` is `com.` followed by the
application's `app.name` (`com.efkit` when it names none), and the handler declares only
`@OnMessage("echo")`. The handler receives the envelope's `data`. `JsonCodec` decodes JSON text and
encodes replies.
Use `wss://` for HTTPS deployments. Validate the upgrade origin and
authenticate it in HTTP middleware or an
upstream proxy; CORS headers do not protect WebSocket handshakes.

### Subscriptions and publishing

A client can subscribe to event patterns with a control frame, a JSON object
such as `{ "efkit": "ws", "action": "subscribe", "pattern": "product_update:{prodId}" }`
(and `unsubscribe` to remove it). Control frames are not CloudEvents, so they do
not collide with an application's `@On("subscribe")` handler. The transport also
handles `{ "efkit": "ws", "action": "ping" }` with a
`{ "efkit": "ws", "action": "pong" }` reply; `pong` frames are ignored. Both
control handlers are built into `@efkit/messaging-ws`, before CloudEvent
validation or application routing. The client in [`@efkit/ui/ws`](/ui/ws/) sends
subscription frames and client-driven heartbeat pings for its `useWs` hook and
channel subscriptions; `useWsEvent` is a shorthand for one exact event.

`WsAdapter` implements `WsPublisher`: `publish(eventName, data, options?)`
sends one CloudEvent to every open connection whose subscription patterns match
`eventName` (`<namespace>:<event>`, such as `product_update:42`). For each
matching connection, the pattern parameters are added to the event's `data`
(`prodId: "42"`), and non-object payloads become `{ data, ...params }`. The
adapter and its endpoint share one hub, so inject the adapter with a named token
to publish from a service or handler:

```ts
import { Module } from "@efkit/core";
import { UseMessaging } from "@efkit/messaging";
import { JsonCodec, ws, type WsAdapter } from "@efkit/messaging-ws";
import { Context, Effect } from "effect";

class ProductsAdapter extends Context.Service<ProductsAdapter, WsAdapter>()("products/ws") {}

const adapter = ws({ server: { url: "/ws" }, codec: JsonCodec }, ProductsAdapter);

@Module()
@UseMessaging({ adapter, handlers: [Echo] })
export class AppModule {}

export const publish = Effect.gen(function* () {
  const socket = yield* ProductsAdapter;
  yield* socket.publish("product_update:42", { name: "Widget" });
});
```

For a separate Effect `SocketServer` layer, pass `connection` to `UseWS`.
The [Socket.IO section](#socketio) shows the same with Socket.IO.
