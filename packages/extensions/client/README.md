# @efkit/client

[![npm](https://img.shields.io/npm/v/@efkit/client/alpha)](https://www.npmjs.com/package/@efkit/client)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/client)

Scoped outbound facades, independent of messaging consumers and RPC servers.

```ts
// An adapter that also consumes (Kafka): publish through the adapter's own connection.
const orders = kafka({ connection, groupId, topics });
@UseMessaging({ adapter: orders, handlers: [OrderHandler] })
@UseClient({ token: OrdersClient, adapter: orders.token })

// A client with no adapter behind it: a scoped definition.
@UseClient({ token: AuditPublisher, client: someClient({ connection: Shared }) })
```

The token is mandatory. Classes, typed symbols and Effect service keys are
supported; duplicates, and missing or invisible dependencies, fail bootstrap. Use
an ordinary `UseLayer` `use` generator to receive multiple facades in a service.
See [the Kafka example](../../../examples/example-kafka/README.md).

`ClientAdapter<T>` is `{ client: T }`: the outbound side of an adapter. It is a
capability, so one class can implement it next to `MessagingAdapter` and share a
connection. `adapter` takes the adapter's token, or its definition to provide it here
too (pass the definition to only one decorator).

## Publishing messages

`@efkit/client` owns the outbound messaging facade, so publishing never needs the consumer
package: `MessagingClient<Channels>` (`publish({ destination, type, data, source?, correlationid?, causationid?, key?, headers? })`),
`messagingClient(publish, codec)` (builds the client from a transport's raw publish step) and
`interceptMessagingClient`. The framework-free `MessagingCodec`, `MessageBytes`,
`MessageHeaders`, and `JsonMessageCodec` contracts live in `@efkit/utils` and are
re-exported here for client compatibility. A publication is a
[CloudEvents](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md) 1.0 envelope:
`type` names the event, `data` is the payload, and the client adds the application prefix
(`com.<app.name>`, `com.efkit` when the application names none) and the `messaging` namespace to form
the envelope's `type`, `com.<app.name>.messaging.<type>`, and generates `id` and `time`. A transport that also consumes
(`@efkit/messaging-kafka`) depends on this package and `@efkit/messaging`; a publish-only app
installs `@efkit/client` and an adapter such as `@efkit/client-kafka`.

Supply a channel map to pair each destination with its `data` type:

```ts
interface Channels {
  "orders.created": { id: string };
  "orders.cancelled": { reason: string };
}
const OrdersClient = createToken<MessagingClient<Channels>>("orders");
```

Without a type argument, any destination accepts unknown `data`. The
scaffolder can generate `Channels` from an AsyncAPI document.

## Lifecycle and middleware

Like HTTP and messaging, a client has a lifecycle. `middleware` hooks stages of
`ClientLifecycle`, `auth -> envelope -> handle -> result`, with the same `@Middleware()` and
`@OnStage(...)` classes as everywhere else:

```ts
@Middleware()
class Bearer {
  @OnStage(ClientLifecycle, "auth")
  auth(context: ClientCallContext<MessagingPublication>) {
    context.request = { ...context.request, headers: { authorization: "Bearer t" } };
  }
}

@UseClient({ token: OrdersClient, adapter: orders.token, middleware: [Bearer] })
```

`context.request` is the facade's own request (a publication, an `HttpClientRequest`); `handle`
sends it, and `context.result` is the response. Each registration has its own
middleware. Without `middleware` calls bypass the lifecycle.

A facade opts in by offering `intercept`: `ClientAdapter.intercept(call)` or
`ClientDefinition.intercept(client, call)` returns the facade with its calls routed through
`call`. `UseClient` rejects `middleware` for a client without it.

`ClientDefinition<T>` declares `acquire`: the facade, or a generator that reads
owner-visible services with `yield* serviceKey(Token)` and yields Effects to
acquire resources (for example `yield* Effect.acquireRelease(...)`). Finalizers
run on shutdown, interruption and bootstrap rollback. Core remains generic DI.
