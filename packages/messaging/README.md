# @effex/messaging

Messaging talks to a transport through an adapter. A `MessagingAdapter` consumes: `consume`
starts the transport (and any server it owns). The module selects it with the `adapter` option,
a token the declaring module provides.

Transports ship a shorthand that provides the adapter and selects it in one step:
`UseMessaging({ adapter: kafka({ connection, groupId, topics }), handlers })`.
`ws(...)` and `socketio(...)` work the same way. The shorthand registers the
adapter under a generated token; pass your own token as the second argument
(`kafka(options, OrdersKafka)`) to inject the adapter elsewhere.

Publishing is a separate capability: a transport that can publish also implements
`ClientAdapter` (from `@effex/client`) on the same class, so both sides share one connection.
`UseClient({ token, adapter })` exposes it. The publishing abstractions (`MessagingClient`,
`MessagingCodec`, `JsonMessageCodec`, `messagingClient`) live in `@effex/client`, so a
publish-only app installs `@effex/client` and a client adapter, not this package.
A transport that only consumes (WebSocket, Socket.IO) simply does not implement it.

Declare incoming messages with `@OnMessage("created")` from `@effex/messaging`.
It delegates to `On("messaging:created")`, including pattern and ordering options.
Wire envelopes use `eventName: "created"`; an already canonical
`eventName: "messaging:created"` is also accepted. Routing does not rewrite the
decoded message. WebSocket, Kafka, Socket.IO, and custom consumers share the
same event identity. Each registration selects only its configured `handlers`,
so separate modules can handle the same name without cross-dispatch.

[`@effex/schema-cli`](../schema-cli/README.md) reads
consumer channel and payload declarations without connecting or mounting a UI.
Legacy groups declared solely with `On` retain their original routed names.
Exact legacy names also work alongside `OnMessage` during migration.

Transport-neutral messaging backed by the existing EventModule dispatch lifecycle.
Each registration supplies an adapter token, a client token, a codec and its
own handlers. Repeated registrations support independently injected clients.
Install a transport adapter such as [`@effex/messaging-kafka`](../messaging-kafka/README.md)
separately.

```ts
import type { MessagingClient, MessagingCodec } from "@effex/client";
import type { MessagingAdapter, MessagingEventContext } from "@effex/messaging";
import { Module, UseLayer, createToken } from "@effex/core";
import { OnMessage, UseMessaging } from "@effex/messaging";

type Order = { eventName: "order"; id: string };
const OrdersAdapter = createToken<MessagingAdapter>("orders-adapter");
const OrdersClient =
  createToken<MessagingClient<{ [destination: string]: Order }>>("orders-client");

const codec: MessagingCodec<Order> = {
  encode: (message) => JSON.stringify(message),
  decode: (bytes) => {
    if (bytes === null) throw new TypeError("Expected an order");
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (
      typeof value !== "object" ||
      value === null ||
      !("eventName" in value) ||
      value.eventName !== "order" ||
      !("id" in value) ||
      typeof value.id !== "string"
    )
      throw new TypeError("Invalid order");
    return { eventName: "order", id: value.id };
  },
};

@OnMessage("order")
class OrderHandler {
  handle(context: MessagingEventContext<Order>) {
    // Process context.message and context.record.
  }
}

@Module()
@UseLayer({
  token: OrdersAdapter,
  useEffect: () => acquireOrdersAdapter(),
})
@UseMessaging({ adapter: OrdersAdapter, codec, handlers: [OrderHandler] })
@UseClient({ token: OrdersClient, adapter: OrdersAdapter })
class OrdersFeature {}
```

`acquireOrdersAdapter` is an application-supplied scoped Effect producing a
`MessagingAdapter`, and a `ClientAdapter` when it can publish. `codec` is optional when the
adapter carries its own, and a transport that dispatches for itself, such as `WsAdapter`,
needs none. Services inject `OrdersClient` and publish with
`yield* ordersMessaging.publish({ destination: "orders", payload: order })`.
The client returns an Effect; the adapter owns transport-specific publication.
`JsonMessageCodec` (from `@effex/client`) is also available for untyped JSON. Custom codecs encode
to text, bytes or null and decode bytes or null, so binary formats do not pass
through a string conversion.

`messagingClient` binds the codec's `encode` when it is created. Mutable state
inside the codec remains live; replacing its methods afterwards does not rewire an
existing client. Decoded values, publication results
and per-message contexts are never cached.

At consumer startup, dispatch snapshots that consumer's candidate handlers
and binds the shared event pipeline. Exact names use indexed matching.
Patterns use the existing event matcher in priority/registration order.

`UseMessaging({ adapter, handlers, middleware })` takes `middleware` like `UseHttp` does: classes
that hook `MessageLifecycle` stages (`@OnStage(MessageLifecycle, "validate")`) for its handlers. The
outbound side has the same idea on `UseClient` with `ClientLifecycle`.

`UseMessaging` registers the handlers with EventModule and imports
MessagingModule. Each handler must declare an `@OnMessage` message matcher; only
handlers attached to that registration are considered. For manual
`UseModule(MessagingModule.configure(() => options))` use, register those handlers with a
visible EventModule owned by the same module. The adapter token must
be visible to their registering module. Each adapter token may be registered
once; use separate tokens and adapters for independent instances.

Consumers start during module startup and wait for application readiness before
dispatching. A delivery runs one module-owned message event on the same EventBus.
It decodes and selects a handler before running
`validate → handle → result` in a fresh scope and store.
An optional `envelope` is an Effect schema: middleware validates and transforms
`input` and `message` in `validate`, after matching. `result` hooks transform
logical output; no stage can acknowledge the record. The event must finish,
including all processing-scope finalizers, before dispatch succeeds and an
adapter may acknowledge it. Inbound deliveries have no reply channel and do not
call `codec.encode`; publication encoding stays in the client.

Message middleware uses `@OnStage(MessageLifecycle, "validate")` or
`@OnStage(MessageLifecycle, "result")`; import `MessageLifecycle` and `OnStage`
from `@effex/events`. Lifecycle matching uses object identity: a copied
lifecycle object does not select these events. String-only stage registrations
are not supported.

Messaging performs one dispatch per delivered record. Escaped failures terminate
processing and reach the owning module's error handler; returning from that handler
does not acknowledge the record. There is no implicit retry, backoff, schedule-metadata
override, or dead-letter policy. Use [`@effex/retry`](../retry/README.md) to explicitly
retry safe work within a handler. Its policy governs only that work, not decoding,
validation, result hooks, processing-scope cleanup, or acknowledgement.

`MessagingDeliveryContext<R, I = R>` exposes the transport's raw `record` and
normal event fields.
`MessagingEventContext<T, R>` extends it with decoded `input` and `message`.
There is no artificial parent delivery event. Each delivery has its own input,
result, metadata and fresh store. `CurrentLifecycleContext` from
`@effex/core/runtime` refers to the active context inside hooks and handlers.
Individual adapters can provide a more specific record type.

### Consumer error handlers

Pass `errorHandlers` to `@UseMessaging` to observe failed deliveries in the module
that owns the consumer. The first listed match runs: `@On(predicate)` matches the
failure value, `@OnError()` from `@effex/events` matches `Error` instances, and an
unmarked handler listed last catches everything else, including non-Errors. The handler's `EventErrorContext` contains the failure (`input`),
Effect `cause`, `step`, and `metadata` (`source: "messaging"`, `module`: owner).

`message.ready` identifies readiness failure; `message.decode` is reported once,
before matching. `message.dispatch` covers matching, middleware
(including envelope validation), the handler, result processing and dispatch
scope cleanup. An escaped dispatch failure is reported once, not automatically
retried. Controlled success and pure interruptions never dispatch an error.
Reporting happens after processing and scope cleanup terminate. It does not
acknowledge the record, even when the error handler returns a successful result.
An error handler's failure is not recursively dispatched as another error.

An adapter can accept a second `consume(dispatch, reportError?)` argument:
`reportError(cause, step)` returns an Effect that reports the adapter's own
record failure and re-fails. Apply it only to adapter-owned work such as
acknowledgement—not to `dispatch(record)`, which already owns its error boundary.
See the [request lifecycle guide](../../docs/request-lifecycles.md) for the full dispatch path.

## Middleware replacement

`MessagingMiddlewareId.envelope` identifies the optional envelope middleware
attached by `UseMessaging`. See [replacing middleware](../../README.md#replacing-middleware).
