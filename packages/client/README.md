# @effex/client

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
supported; duplicates and missing or invisible dependencies fail composition
before acquisition. Use ordinary `UseLayer` factory injection to receive multiple
facades in a service. See [the Kafka example](../../apps/example-kafka/README.md).

`ClientAdapter<T>` is `{ client: T }`: the outbound side of an adapter. It is a
capability, so one class can implement it next to `MessagingAdapter` and share a
connection. `adapter` takes the adapter's token, or its definition to provide it here
too (pass the definition to only one decorator).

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
sends it, and `context.result` is the response. `handlers` do not exist on a client: they serve
inbound calls (`UseHttp`, `UseMessaging`), a client only has middleware. Each registration has
its own middleware. Without `middleware` calls bypass the lifecycle.

A facade opts in by offering `intercept`: `ClientAdapter.intercept(call)` or
`ClientDefinition.intercept(client, call)` returns the facade with its calls routed through
`call`. `UseClient` rejects `middleware` for a client without it.

`ClientDefinition<T>` declares `inject` and a scoped `acquire` Effect returning `T`.
Finalizers run on shutdown, interruption and bootstrap rollback. Core remains generic DI.
