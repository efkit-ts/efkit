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
matching, `WsEnvelope` validates and transforms the entire message in the
`validate` lifecycle stage using `Schema.decodeUnknownEffect`. Matchers see the
decoded pre-schema value; handlers receive the transformed value.
`rawMessage` remains the original frame. No envelope is required or
implicitly unwrapped. Without a schema, the codec's decoded value passes through
unchanged. Schema failures skip the business handler and close the connection
with code 1011. The schema affects incoming messages only, not reply encoding.
If a schema normalizes `eventName`, update the matcher to accept the original
decoded name: normalization no longer changes routing.

Effectful schema transformations execute in the request fiber and can use
host-provided Effect services. Because schemas are registered through
decorators, their service requirements are not inferred by `createApplication`;
the host must provide them.

Each message must match exactly one handler at the highest matching priority
registered for its endpoint (`On` accepts `priority` and `prepend`).
The event bus prepares the endpoint's candidate group at bootstrap; each
connection uses that plan for all its frames. Pure literal text groups use a
lookup table. Predicates still see each decoded frame and run in priority/registration order.
Unmatched or overlapping matches fail and close the connection with code 1011.
Messages on a connection are handled in order. A handler can return text or
any value accepted by the selected codec, or `undefined` to send nothing;
Promises, Effects and supported generators are also accepted.

Each frame runs a module-owned `WsFrame` event on the same EventBus:
`parse → handle → return`. Its ordinary compiled `parse` hook calls the bound
`codec.decode`; `handle` dispatches a nested message event with
`validate → handle → result`. The message has a fresh store, scope, input, result
and metadata. After its result hooks and scope cleanup succeed, the outer
`return` hook calls `codec.encode` for a defined reply. `undefined` sends nothing.
These transport hooks are internal, not new lifecycle configuration options.

Message middleware uses `@OnStage(MessageLifecycle, "validate")` or
`@OnStage(MessageLifecycle, "result")`; import `MessageLifecycle` and `OnStage`
from `@effex/events`. Lifecycle matching uses object identity, so use the
exported constant rather than a copied lifecycle object. Stage-name-only
registrations are not supported.

The native write happens only after the entire frame event, including its own
scope finalizers, succeeds. Neither inner nor outer cleanup failure can send a
reply. Sending, backpressure and frame-type checks stay protected transport work.

`WsConnectionContext` exposes HTTP `request` and Effect `socket`;
`WsFrameContext<I = WsFrame>` adds event fields and the original `rawMessage`
(its outer `input` is the frame). `WsEventContext<T>` extends that frame context,
with decoded `input` and `message`. Its `parent` is the actual frame context,
including inherited outer fields; its store and metadata are not copied from the
parent. Correlation and causation link the nested metadata. Metadata has source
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
a WebSocket-owned failure again. With timing enabled, connection steps belong
to `source: "ws", eventKind: "connection"`; each frame has its own `"message"`
timer. Error dispatch gets a child `"error"` timer with `parentEventId` pointing
to the failed operation. `event.cleanup` measures each event's scope release.
The frame and nested message share the operation's readonly `context.timings`
array, including the compiled `codec.decode` and `codec.encode` hooks. Records
are indexed by id (`timings[record.id] === record`); each record's `children`
references the same nodes for tree rendering. Every frame has its own array,
so connection lifetime does not accumulate all prior frames. Timing
collection is opt-in through `EFFEX_TRACE_TIMING=1` and Debug logging; without
timing, no tree is allocated.

The HTTP upgrade occurs before event middleware and handlers. Validate origins
and authenticate upgrades in HTTP middleware or an upstream proxy: CORS response
headers do not protect WebSocket handshakes. HTTP payload middleware is not
supported on WebSocket handlers. There is no MessagePack, Socket.IO compatibility
or subprotocol selection.

The uWS adapter uses its default 16 KiB maximum message size and 120-second idle
timeout. It closes the connection if unread messages exceed its 64 KiB buffer,
and reports write backpressure failures. See
[`@effex/http-uws`](../http-uws/README.md).
