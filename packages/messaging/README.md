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
each decoded message in declaration order, including on retry.

`UseMessaging` registers the handlers with EventModule and imports
MessagingModule. Each handler must declare an `@On` message matcher; only
handlers attached to that registration are considered. For manual
`UseModule(MessagingModule, options)` use, register those handlers with a
visible EventModule owned by the same module. Adapter and client tokens must
be visible to their registering module. Each adapter token may be registered
once; use separate tokens and adapters for independent instances.

Consumers start during module startup and wait for application readiness before
dispatching. A decoded message runs through EventModule middleware and its
handler. Typed handler/dispatch failures are retried up to three times after
the initial attempt, with exponential backoff and jitter; decoding failures
are not retried. Defects and interruption are not retried. The adapter receives
the final failure and must not acknowledge a failed message. No dead-letter
policy is applied. The retry schedule is acquired only after the first typed
failure; successful dispatches do not construct a retry driver. The initial
attempt still receives Effect's initial schedule metadata, and retry attempts
retain their normal metadata, backoff and jitter.

`MessagingEventContext` exposes `message`, the original decoded `input`, and
the transport's raw `record`, in addition to the normal event metadata and
store. Individual adapters can provide a more specific record type.
