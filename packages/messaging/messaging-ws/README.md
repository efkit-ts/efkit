# @efkit/messaging-ws

[![npm](https://img.shields.io/npm/v/@efkit/messaging-ws/alpha)](https://www.npmjs.com/package/@efkit/messaging-ws)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/messaging/messaging-ws)

The long form is `UseMessaging({ adapter: ws({ server: { url }, codec }, token?), handlers })`.
`ws` provides a `WsAdapter` under `token`, or a generated one. `WsAdapter`
implements `MessagingAdapter`. It serves
connections in one of two ways, and both run the same handlers:

- **On the HTTP server (default).** The shorthand mounts an upgrade endpoint on the declaring
  module's HTTP module. Whichever HTTP server the application runs serves it: Node, Bun or
  uWebSockets all upgrade through Effect's `HttpServerRequest.upgrade`. Handlers receive the
  upgrade `request`. Use the shorthand rather than `MessagingModule.configure` alone.
- **On its own socket server.** Pass `connection`, a `Layer` providing Effect's `SocketServer`
  (for example `NodeSocketServer.layerWebSocket({ port })`). The adapter starts it in `consume`,
  so it also works with explicit registration (`@UseLayer(ws({ ... }, Token).provider)` with
  `@UseMessaging({ adapter: Token, handlers })`) and needs no HTTP module. Handlers have no
  `request` in this mode: `context.request` is `undefined`.

A dedicated module keeps either mode tidy:

```ts
@Module()
@UseWS({ server: { url: "/echo" }, codec: JsonCodec, handlers: [EchoHandler] })
class WsModule {}
```

`UseWS` is its shorthand. Both forms use the same EventBus admission and
drain and the same connection and frame cleanup. The
[uWebSockets example](../../../examples/example-uws/README.md) uses the HTTP-hosted
mode.

The following example uses HTTP-hosted WebSocket endpoints. They use
`@efkit/messaging` message handlers and share `@efkit/http` routing and the
host-provided Effect `HttpServer`. The server must support
`HttpServerRequest.upgrade`, such as `@efkit/http-uws`. This mode does not
start a separate listener.

```ts
import type { WsEventContext, WsEventHandler } from "@efkit/messaging-ws";
import { Module } from "@efkit/core";
import { JsonCodec, OnMessage, UseWS } from "@efkit/messaging-ws";

@OnMessage("ping")
class Ping implements WsEventHandler {
  handle() {
    return "pong";
  }
}

@OnMessage("subscribe")
class Subscribe implements WsEventHandler<{ topic: string }> {
  handle(context: WsEventContext<{ topic: string }>) {
    return { subscribed: context.message.topic };
  }
}

@Module()
@UseWS({ server: { url: "/echo" }, handlers: [Ping], codec: JsonCodec })
@UseWS({ server: { url: "/events" }, handlers: [Subscribe], codec: JsonCodec })
class AppModule {}
```

For HTTP-hosted endpoints, provide an Effect HTTP server Layer to the
application, as described in [`@efkit/http`](../../http/http/README.md). `server.url`
is the complete WebSocket endpoint path, not an HTTP route prefix. HTTP and
WebSocket endpoints share the server and route collision checks.

Frames are [CloudEvents](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md)
1.0 envelopes in structured mode, as JSON text. The default `JsonCodec` parses text frames and
encodes replies as JSON text; invalid JSON, binary input and non-serializable replies fail
explicitly.

An endpoint can supply its own synchronous `WsCodec`. Its `decode(frame)`
receives a `string | Uint8Array` and returns the envelope object to validate; its
`encode(message)` returns a `string | Uint8Array` reply. Custom codecs control
their own decoding; no additional JSON parsing runs afterward. Codec failures
close the connection with code 1011.

Codec and dispatch methods are bound when the connection is established, rather
than looked up for each frame. Mutable codec instance state remains live, and
messages, decoded values and handler results are never cached.

A frame's envelope `type` is `<prefix>.ws.<event>`, such as `com.acme.ws.ping`, where `<prefix>` is
`com.` followed by the application's `app.name` (`com.efkit` when it names none). Send
`{"specversion":"1.0","id":"1","source":"client:app","type":"com.efkit.ws.ping","time":"2026-12-09T08:42:00Z","data":{}}`
to `/echo`. `@OnMessage("ping")` declares `messaging:ping`, exactly the same identity used by Kafka,
Socket.IO, and custom messaging consumers; the prefix and the `ws` namespace never appear in a
handler declaration. The endpoint's configured `handlers` choose the destination module, not a
transport-specific event namespace. The envelope's `data` is the handler's `input`, `message` and
`payload`; the envelope is the context's `event`, so its `source` is `event.source`. An envelope that is malformed or belongs to
another application fails at `ws.decode` and closes the connection with code 1011; so does a
frame that is not an envelope, such as a bare string. The namespace is not checked: a frame is
routed by its event, and one no handler declares closes the connection the same way.
Groups using only `On("name")` keep their routed names.

A reply is also an envelope: its `type` is `<prefix>.ws.<event>.reply`, its `data` is the handler's
result; it continues the request envelope's `correlationid` (its `id` when the request names none) and its `causationid` is the request envelope's `id`. A custom codec serializes that
envelope object.

Each message must match exactly one handler at the highest matching priority
registered for its endpoint (`OnMessage` accepts `priority` and `prepend`).
The event bus prepares the endpoint's candidate group at bootstrap; each
connection uses that plan for all its frames. Pure literal text groups use a
lookup table. Patterns use the existing event matcher.
Unmatched or overlapping matches fail and close the connection with code 1011.
Messages on a connection are handled in order. A handler can return text or
any value accepted by the selected codec, or `undefined` to send nothing;
Promises, Effects and supported generators are also accepted.

Each frame runs one module-owned message event on the same EventBus.
After decoding and selection, it runs `validate → handle → result` with a
fresh store, scope, input, result and event. After result hooks and scope
cleanup succeed, transport work calls `codec.encode` for a defined reply.
`undefined` sends nothing.
These transport hooks are internal, not new lifecycle configuration options.

Message middleware uses `@OnStage(MessageLifecycle, "validate")` or
`@OnStage(MessageLifecycle, "result")`; import `MessageLifecycle` and `OnStage`
from `@efkit/events`. Lifecycle matching uses object identity, so use the
exported constant rather than a copied lifecycle object. Stage-name-only
registrations are not supported.

The native write happens only after the entire frame event, including its
scope finalizers, succeeds. A cleanup failure cannot send a
reply. Sending, backpressure and frame-type checks stay protected transport work.

`WsConnectionContext` exposes HTTP `request` and Effect `socket`;
`WsFrameContext<I = WsFrame>` adds event fields and the original `rawMessage`
(its raw input is the frame). `WsEventContext<T>` extends that frame context,
with decoded `input` and `message`.
Each message has its own store and event. `event` is the received envelope, so `event.source` is its `source`
and `module` identifies the module decorated with `@UseWS`.
`CurrentLifecycleContext` from `@efkit/core/runtime` refers to the active context
inside hooks and handlers. Use `WsEventHandler<T>` for validated message types.
A peer disconnect interrupts the request fiber on uWS; use scoped finalizers for
cleanup.

### Subscriptions and publishing

A client can subscribe to event patterns with a transport control frame, a JSON object such as
`{ "efkit": "ws", "action": "subscribe", "pattern": "product_update:{prodId}" }`; `unsubscribe`
removes the same pattern. The transport also has a built-in heartbeat handler: a
`{ "efkit": "ws", "action": "ping" }` frame is answered with
`{ "efkit": "ws", "action": "pong" }`, and an incoming `pong` is ignored. Control frames are not
CloudEvents and are intercepted before handler routing, so an application's `@On("subscribe")` and
`@On("ping")` handlers keep working. A pattern uses the event pattern syntax
(`product_update:{prodId}`, `product_update:*`, or an exact event name such as `product_update:42`);
an invalid pattern fails the frame and closes the connection with code 1011.

`WsAdapter` implements `WsPublisher`:

```ts
publish<T>(eventName: string, data: T, options?: WsPublishOptions): Effect.Effect<void, unknown>;
```

`eventName` is an internal identity (`<namespace>:<event>`, such as `product_update:42`). The
adapter builds one CloudEvent with type `<prefix>.<namespace>.<event>` and writes it only to open
connections whose subscription patterns match `eventName`. For each matching connection, the
matched pattern parameters are added to the event's `data`: `{ ...data, ...params }` for an object
payload, `{ data, ...params }` for another defined payload and `{ ...params }` when it is
`undefined`. `options` accepts `source`, `subject`, `correlationid`, `causationid` and
`datacontenttype`. Connections with no matching subscription receive nothing; a failed write to one
connection does not fail the publish.

One `ws()` definition creates one hub shared by its endpoint and its adapter provider, so name the
adapter with a token to publish from a service or handler:

```ts
import { Module } from "@efkit/core";
import { UseMessaging } from "@efkit/messaging";
import { JsonCodec, OnMessage, ws, type WsAdapter, type WsEventContext } from "@efkit/messaging-ws";
import { Context, Effect } from "effect";

@OnMessage("echo")
class Echo {
  handle(context: WsEventContext) {
    return { echoed: context.message };
  }
}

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

The [`@efkit/ui/ws`](../../ui/ui/README.md#websocket) service and its React and Ripple hooks send
these control frames, send heartbeat pings and deliver matched events to components.

### Connection and frame errors

`@UseWS` accepts `errorHandlers` from `@efkit/events`.
They belong to the registering module, not the HTTP server or an individual path.
The first listed handler that matches runs: use `@On(predicate)` or `@OnError(Class)`
for specific failures, and list an unmarked handler last to catch everything else,
including non-Errors.
An error handler receives an `EventErrorContext`: `input` is the failure,
`cause` is the Effect cause, `module` is the owner, and `step` names
where it failed:

| Work                                           | `step`                                               |
| ---------------------------------------------- | ---------------------------------------------------- |
| Prepare, upgrade or acquire socket sides       | `ws.prepare`, `ws.upgrade`, `ws.reader`, `ws.writer` |
| Read a batch or decode a frame before matching | `ws.read`, `ws.decode`                               |
| Match and execute, encode a reply or write it  | `ws.dispatch`, `ws.encode`, `ws.write`               |
| Release connection resources                   | `ws.cleanup`                                         |

Frame failures are reported once, after processing and scope cleanup terminate,
before the failure propagates. An error handler's own failure is not recursively
reported. Its result is never a
reply; a frame failure still ends processing and attempts a 1011 close. A socket
that is already closed needs no further close. Normal closes (1000, 1001, or no
status code) and pure interruptions do not dispatch errors. HTTP does not report
a WebSocket-owned failure again.

The HTTP upgrade occurs before event middleware and handlers. Validate origins
and authenticate upgrades in HTTP middleware or an upstream proxy: CORS response
headers do not protect WebSocket handshakes. HTTP payload middleware is not
supported on WebSocket handlers.

The uWS adapter uses its default 16 KiB maximum message size and 120-second idle
timeout. It closes the connection if unread messages exceed its 64 KiB buffer,
and reports write backpressure failures. See
[`@efkit/http-uws`](../../http/http-uws/README.md).
