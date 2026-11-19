# @effex/messaging

Transport-neutral messaging backed by the existing EventModule dispatch lifecycle.
Each registration supplies an adapter token, a client token, a codec and its
own handlers. Repeated registrations support independently injected clients.
Install a transport adapter such as [`@effex/messaging-kafka`](../messaging-kafka/README.md)
separately.

```ts
import { Module, UseLayer, createToken } from "@effex/core";
import { On } from "@effex/events";
import { UseMessaging } from "@effex/messaging";
import type {
  MessagingAdapter,
  MessagingClient,
  MessagingCodec,
  MessagingEventContext,
} from "@effex/messaging";

type Order = { eventName: "order"; id: string };
const OrdersAdapter = createToken<MessagingAdapter>("orders-adapter");
const OrdersClient = createToken<MessagingClient<Order>>("orders-client");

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

@On({ eventName: "order" })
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
@UseMessaging({ adapter: OrdersAdapter, client: OrdersClient, codec, handlers: [OrderHandler] })
class OrdersFeature {}
```

`acquireOrdersAdapter` is an application-supplied scoped Effect producing a
`MessagingAdapter`. Services inject `OrdersClient` and publish with
`yield* ordersMessaging.publish({ destination: "orders", payload: order })`.
The client returns an Effect; the adapter owns transport-specific publication.
`JsonMessageCodec` is also available for untyped JSON. Custom codecs encode
to text, bytes or null and decode bytes or null, so binary formats do not pass
through a string conversion.

Codec and adapter publication methods are bound during startup. Mutable state
inside those instances remains live; replacing their methods after startup does
not rewire an existing client or consumer. Decoded values, publication results
and per-message contexts are never cached.

At consumer startup, `prepareMessageDispatch` snapshots that consumer's
candidate handlers and binds the shared event pipeline. Literal text groups
use a lookup table. Predicates and named-object matchers still evaluate on
each decoded message in priority/registration order.

`UseMessaging` registers the handlers with EventModule and imports
MessagingModule. Each handler must declare an `@On` message matcher; only
handlers attached to that registration are considered. For manual
`UseModule(MessagingModule, options)` use, register those handlers with a
visible EventModule owned by the same module. Adapter and client tokens must
be visible to their registering module. Each adapter token may be registered
once; use separate tokens and adapters for independent instances.

Consumers start during module startup and wait for application readiness before
dispatching. A delivery runs a module-owned `Messaging` event on the same
EventBus. Its compiled `parse` hook calls the bound `codec.decode`; its `handle`
dispatches a nested message event. The decoded message is matched, then runs
`validate → handle → result` in a fresh scope and store.
An optional `envelope` is an Effect schema: middleware validates and transforms
`input` and `message` in `validate`, after matching. `result` hooks transform
logical output; no stage can acknowledge the record. The outer event must finish,
including all inner and outer scope finalizers, before dispatch succeeds and an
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
normal event fields; the outer `input` is the record.
`MessagingEventContext<T, R>` extends it with decoded `input` and `message`.
Its `parent` is the actual delivery context, with automatic inheritance of outer
fields, but its own input, result, metadata and fresh store. Correlation and
causation link the nested metadata. `CurrentLifecycleContext` from
`@effex/core/runtime` refers to the active context inside hooks and handlers.
Individual adapters can provide a more specific record type.

### Consumer error handlers

Pass `errorHandlers` and/or `defaultErrorHandler` to `@UseMessaging` to observe
failed deliveries in the module that owns the consumer. An `@On(predicate)`
class in `errorHandlers` matches the failure value; `@OnError()` from
`@effex/events` in `handlers` is shorthand for an Error-only error handler, not
a record matcher. The default handles otherwise unmatched failures, including
non-Errors. The handler's `EventErrorContext` contains the failure (`input`),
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
With timing enabled, each delivery has a `"messaging"` / `"message"` total,
including protected commit. `event.cleanup` measures each event's scope release. Outer
and nested contexts share the operation's readonly id-indexed `timings` array,
including compiled parse/handler hooks.
`timings[record.id] === record`, and each record's `children` references the same
nodes for tree rendering. Collection requires
`EFFEX_TRACE_TIMING=1` and Debug logging; no tree is allocated when disabled. An error
event has a child `"error"` timer linked through `parentEventId`, after the
failed step. See the [complete call paths and timing guide](../../docs/request-lifecycles.md).
