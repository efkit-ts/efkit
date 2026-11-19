# @effex/ws

WebSocket endpoints use `@effex/events` message handlers and share
`@effex/http` routing and its host-provided Effect `HttpServer`. The server
must support `HttpServerRequest.upgrade`, such as `@effex/http-uws`.
This package does not start a listener.

```ts
import { Module } from "@effex/core";
import { JsonCodec, On, UseWS } from "@effex/ws";
import { Schema } from "effect";
import type { WsEventContext, WsEventHandler } from "@effex/ws";

const Envelope = Schema.Struct({
  eventName: Schema.String,
  payload: Schema.String,
});

@On("ping")
class Ping implements WsEventHandler {
  handle() {
    return "pong";
  }
}

@On({ eventName: "subscribe" })
class Subscribe implements WsEventHandler<typeof Envelope.Type> {
  handle(context: WsEventContext<typeof Envelope.Type>) {
    return { subscribed: context.message.payload };
  }
}

@On((message) => message instanceof Uint8Array)
class BinaryEcho implements WsEventHandler {
  handle(context: WsEventContext) {
    if (!(context.message instanceof Uint8Array)) throw new TypeError("Expected bytes");
    return context.message;
  }
}

@Module()
@UseWS({
  server: { url: "/echo" },
  handlers: [Ping, BinaryEcho],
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

`@On("ping")` matches a decoded string exactly,
`@On({ eventName: "subscribe" })` matches an object with that property, and
`@On((message) => ...)` matches using a synchronous predicate. Predicates
receive the decoded value as `unknown` and must return a boolean. For a regular
function instead of an arrow predicate, use `@On({ filter: myPredicate })`.
Class- and symbol-based `@On` registrations remain available for ordinary events.

An optional `envelope` is a native Effect schema. After codec decoding and
before matching, it validates and transforms the entire message using
`Schema.decodeUnknownEffect`. Matchers and handlers receive the transformed
value; `rawMessage` remains the original frame. No envelope is required or
implicitly unwrapped. Without a schema, the codec's decoded value passes through
unchanged. Schema failures skip dispatch and close the connection with code 1011. The schema affects incoming messages only, not reply encoding.

Effectful schema transformations execute in the request fiber and can use
host-provided Effect services. Because schemas are registered through
decorators, their service requirements are not inferred by `createApplication`;
the host must provide them.

Each message must match exactly one handler registered for its endpoint.
The event bus prepares the endpoint's candidate group at bootstrap; each
connection uses that plan for all its frames. Pure literal text groups use a
lookup table. Predicates still see each decoded frame and run in declaration order.
Unmatched or overlapping matches fail and close the connection with code 1011.
Messages on a connection are handled in order. A handler can return text or
any value accepted by the selected codec, or `undefined` to send nothing;
Promises, Effects and supported generators are also accepted.

Each message receives its own event lifecycle, store, DI and middleware. The
context exposes the decoded message as both `input` and `message`, the original
`rawMessage`, HTTP `request` and Effect
`socket`; metadata has source `"ws"` and module `HttpModule`. Use
`WsEventContext<T>` and `WsEventHandler<T>` for validated message types. A peer
disconnect interrupts the request fiber on uWS; use scoped finalizers for cleanup.

The HTTP upgrade occurs before event middleware and handlers. Validate origins
and authenticate upgrades in HTTP middleware or an upstream proxy: CORS response
headers do not protect WebSocket handshakes. HTTP payload middleware is not
supported on WebSocket handlers. There is no MessagePack, Socket.IO compatibility
or subprotocol selection.

The uWS adapter uses its default 16 KiB maximum message size and 120-second idle
timeout. It closes the connection if unread messages exceed its 64 KiB buffer,
and reports write backpressure failures. See
[`@effex/http-uws`](../http-uws/README.md).
