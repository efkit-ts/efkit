# @effex/messaging-ws

The long form is `UseMessaging({ adapter: ws({ server: { url }, codec, envelope }, token?), handlers })`.
`ws` provides a `WsAdapter` under `token`, or a generated one. `WsAdapter` is the consuming
side only, so it implements `MessagingAdapter` and not `ClientAdapter`; publishing is not part of it yet. It serves
connections in one of two ways, and both run the same handlers:

- **On the HTTP server (default).** The shorthand mounts an upgrade endpoint on the declaring
  module's HTTP module. Whichever HTTP server the application runs serves it: Node, Bun or
  uWebSockets all upgrade through Effect's `HttpServerRequest.upgrade`. Handlers receive the
  upgrade `request`. Use the shorthand rather than `MessagingModule.configure` alone.
- **On its own socket server.** Pass `connection`, a `Layer` providing Effect's `SocketServer`
  (for example `NodeSocketServer.layerWebSocket({ port })`). The adapter starts it in `consume`,
  so it works in the concept form too (`@UseLayer(ws({ ... }, Token).provider)` with
  `@UseMessaging({ adapter: Token, handlers })`) and needs no HTTP module. Handlers have no
  `request` in this mode: `context.request` is `undefined`.

A dedicated module keeps either mode tidy:

```ts
@Module()
@UseWS({ server: { url: "/echo" }, codec: JsonCodec, handlers: [EchoHandler] })
class WsModule {}
```

`UseWS` is its shorthand, not a second registration engine. Both share the HTTP
listener, EventBus admission/drain and existing connection/frame scoped cleanup.
See [the two-path example](../../apps/example-uws/README.md).

WebSocket endpoints use `@effex/messaging` message handlers and share
`@effex/http` routing and its host-provided Effect `HttpServer`. The server
must support `HttpServerRequest.upgrade`, such as `@effex/http-uws`.
This package does not start a listener.

```ts
import type { WsEventContext, WsEventHandler } from "@effex/messaging-ws";
import { Module } from "@effex/core";
import { JsonCodec, OnMessage, UseWS } from "@effex/messaging-ws";
import { Schema } from "effect";

const Envelope = Schema.Struct({
  eventName: Schema.String,
  payload: Schema.String,
});

@OnMessage("ping")
class Ping implements WsEventHandler {
  handle() {
    return "pong";
  }
}

@OnMessage("subscribe")
class Subscribe implements WsEventHandler<typeof Envelope.Type> {
  handle(context: WsEventContext<typeof Envelope.Type>) {
    return { subscribed: context.message.payload };
  }
}

@Module()
@UseWS({
  server: { url: "/echo" },
  handlers: [Ping],
  codec: JsonCodec,
})
@UseWS({
  server: { url: "/events" },
  handlers: [Subscribe],
  codec: JsonCodec,
  envelope: Envelope,
})
class AppModule {}
```

Provide an Effect HTTP server Layer to the application, as described in
[`@effex/http`](../http/README.md). `server.url` is the complete WebSocket
endpoint path, not an HTTP route prefix. HTTP and WebSocket endpoints share the
server and route collision checks.

The default `PlaintextCodec` leaves text frames as strings and binary frames as
`Uint8Array`; it does not parse JSON. It encodes text and byte replies unchanged
and rejects other reply values. Set `codec: JsonCodec` to parse JSON text frames
and encode replies as JSON text. Invalid JSON, binary JSON input and
non-serializable replies fail explicitly.

An endpoint can supply its own synchronous `WsCodec`. Its `decode(frame)`
receives a `string | Uint8Array` and returns the message to match; its
`encode(message)` returns a `string | Uint8Array` reply. Custom codecs control
their own decoding; no additional JSON parsing runs afterward. Codec failures
close the connection with code 1011.

Codec and dispatch methods are bound when the connection is established, rather
than looked up for each frame. Mutable codec instance state remains live, and
messages, decoded values and handler results are never cached.

Send `{"eventName":"ping"}` to `/echo`, or an envelope naming `subscribe`
to `/events`. `@OnMessage("ping")` declares `messaging:ping`, exactly the
same identity used by Kafka, Socket.IO, and custom messaging consumers.
The endpoint's configured `handlers` choose the destination module, not a
transport-specific event namespace. The decoded input remains unchanged.
Bare strings and bytes are payloads, not routing keys; custom codecs must
decode an object with a string `eventName` to route them.
Legacy groups using only `On("name")` keep their original routed names.

An optional `envelope` is a native Effect schema. After codec decoding and
matching, `WsEnvelope` validates and transforms the entire message in the
`validate` lifecycle stage using `Schema.decodeUnknownEffect`. Matchers see the
envelope-normalized event name; handlers receive the transformed value.
`rawMessage` remains the original frame. No envelope is required or
implicitly unwrapped. Without a schema, the codec's decoded value passes through
unchanged. Schema failures skip the business handler and close the connection
with code 1011. The schema affects incoming messages only, not reply encoding.
An envelope transformation can normalize `eventName` before selection.

Effectful schema transformations execute in the request fiber and can use
host-provided Effect services. Because schemas are registered through
decorators, their service requirements are not inferred by `createApplication`;
the host must provide them.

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
fresh store, scope, input, result and metadata. After result hooks and scope
cleanup succeed, transport work calls `codec.encode` for a defined reply.
`undefined` sends nothing.
These transport hooks are internal, not new lifecycle configuration options.

Message middleware uses `@OnStage(MessageLifecycle, "validate")` or
`@OnStage(MessageLifecycle, "result")`; import `MessageLifecycle` and `OnStage`
from `@effex/events`. Lifecycle matching uses object identity, so use the
exported constant rather than a copied lifecycle object. Stage-name-only
registrations are not supported.

The native write happens only after the entire frame event, including its
scope finalizers, succeeds. A cleanup failure cannot send a
reply. Sending, backpressure and frame-type checks stay protected transport work.

`WsConnectionContext` exposes HTTP `request` and Effect `socket`;
`WsFrameContext<I = WsFrame>` adds event fields and the original `rawMessage`
(its raw input is the frame). `WsEventContext<T>` extends that frame context,
with decoded `input` and `message`. There is no artificial parent frame event.
Each message has its own store and metadata. Metadata has source
`"ws"` and identifies the module decorated with `@UseWS`.
`CurrentLifecycleContext` from `@effex/core/runtime` refers to the active context
inside hooks and handlers. Use `WsEventHandler<T>` for validated message types.
A peer disconnect interrupts the request fiber on uWS; use scoped finalizers for
cleanup.

### Connection and frame errors

`@UseWS` accepts `errorHandlers` and `defaultErrorHandler` from `@effex/events`.
They belong to the registering module, not the HTTP server or an individual path.
List an `@On(predicate)` class in `errorHandlers` for a specific failure, or put
an `@OnError()` class in `handlers` as shorthand to match `Error` instances.
Use `defaultErrorHandler` for otherwise unmatched failures, including non-Errors.
An error handler receives an `EventErrorContext`: `input` is the failure,
`cause` is the Effect cause, `metadata.module` is the owner, and `step` names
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
supported on WebSocket handlers. There is no MessagePack, Socket.IO compatibility
or subprotocol selection.

The uWS adapter uses its default 16 KiB maximum message size and 120-second idle
timeout. It closes the connection if unread messages exceed its 64 KiB buffer,
and reports write backpressure failures. See
[`@effex/http-uws`](../http-uws/README.md).

## Middleware replacement

`WsMiddlewareId.envelope` identifies the optional envelope middleware attached
by `UseWS`. See [replacing middleware](../../README.md#replacing-middleware).
