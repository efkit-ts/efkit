---
title: Outbound clients
description: Add outbound facades and share an adapter when needed.
---

`@efkit/client` registers outbound facades through `UseClient`. Give each
facade a token and a client definition or adapter. Client middleware uses
`ClientLifecycle`; it is registered with the client that uses it.

## Supported clients

- [HTTP client](/extensions/client-fetch/): `fetchClient` or `fetchApi` from
  `@efkit/client-fetch`.
- [gRPC client](/extensions/client-grpc/): `grpcClient` from `@efkit/client-grpc`.
- [Kafka client](/extensions/client-kafka/): `kafkaClient` from
  `@efkit/client-kafka`.
- [SMTP mailer](/extensions/client-mailer/): `smtpMailer` from
  `@efkit/client-mailer`.

`UseClient` also accepts an application-provided `ClientAdapter`.

## A custom adapter

An adapter is the outbound side of a transport: the facade it offers, with an
optional `intercept` that routes its calls through `call`. Interception is
what `middleware` needs.

```ts
import type { ClientAdapter } from "@efkit/client";

interface ClientAdapter<T = unknown> {
  readonly client: T;
  intercept?(call: ClientIntercept): T;
}
```

The transport registers its adapter with an `AdapterDefinition`: a `token`
plus the `provider` that builds it. Pass the definition to one `UseClient`
registration and its token to the others, so the provider registers once and
the facade is shared:

```ts
import { UseClient } from "@efkit/client";
import { Module } from "@efkit/core";

const adapter = {
  token: Orders,
  *provider() {
    const connection = yield* serviceKey(OrdersConnection);
    return { client: connection.orders() };
  },
};

@Module()
@UseClient({ token: Orders, adapter })
class OrdersClientModule {}
```

A transport that also consumes implements `MessagingAdapter` on the same
class, so both sides share one connection. Take the outbound abstractions
from `@efkit/client`: `MessagingClient` is what an application holds to
publish, and `messagingClient(publish, codec)` builds the standard facade
over a transport's raw `publish`.

See the [`@efkit/client` reference](/api/client/) for registration and
[Write your extension](/extensions/write-your-extension/) for how a module
resolves an adapter.
