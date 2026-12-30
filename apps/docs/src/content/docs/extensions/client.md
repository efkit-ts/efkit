---
title: Outbound clients
description: Add outbound facades and share an adapter when needed.
---

`@efkit/client` registers outbound facades through `UseClient`. Give each
facade a token and a client definition or adapter. Client middleware uses
`ClientLifecycle`; it is registered with the client that uses it.

## Supported clients

- [HTTP client](/extensions/client-fetch/): `fetchClient` from
  `@efkit/client-fetch`, with typed requests built by `createApi` from
  `@efkit/utils`.
- [gRPC client](/extensions/client-grpc/): `grpcClient` from `@efkit/client-grpc`.
- [Kafka client](/extensions/client-kafka/): `kafkaClient` from
  `@efkit/client-kafka`.
- [Mail client](/extensions/client-mailer/): `mailClient` from
  `@efkit/client-mailer`.
- [Storage client](/extensions/client-storage/): `storageClient` from
  `@efkit/client-storage`.

`UseClient` also accepts an application-provided `ClientAdapter`.

## Choose a registration form

Use `client: { acquire }` when the registration only needs a facade. `acquire`
can be a value or a generator that reads module-visible services or acquires
resources with scoped cleanup. Use `adapter` when a transport supplies a client
or an adapter needs to be shared, for example between a messaging consumer and
publisher. Inject the facade by its `token` with `yield* serviceKey(Token)`.

## A custom adapter

An adapter is the outbound side of a transport: the facade it offers, with an
optional `intercept` that routes its calls through `call`. Interception is
what `middleware` needs.

```ts
import type { ClientIntercept } from "@efkit/client";

interface ClientAdapter<T = unknown> {
  readonly client: T;
  intercept?(call: ClientIntercept): T;
}
```

An `AdapterDefinition` names the adapter's own token and the `provider` that
builds it. The facade uses a separate token. Pass the definition to one
registration and its adapter token to any additional registrations that reuse
the provider:

```ts
import type { AdapterDefinition } from "@efkit/core/extension";
import { UseClient, type ClientAdapter } from "@efkit/client";
import { createToken, Module, serviceKey, UseLayer } from "@efkit/core";
import { Effect } from "effect";

interface Rates {
  quote(cents: number): Effect.Effect<number>;
}

const RateAdapter = createToken<ClientAdapter<Rates>>("rates-adapter");
const RateClient = createToken<Rates>("rates");
const adapter: AdapterDefinition<ClientAdapter<Rates>> = {
  token: RateAdapter,
  provider: {
    token: RateAdapter,
    use: { client: { quote: (cents: number) => Effect.succeed(cents * 2) } },
  },
};

class Shipping {
  *quote(cents: number) {
    const rates = yield* serviceKey(RateClient);
    return yield* rates.quote(cents);
  }
}

@Module()
@UseClient({ token: RateClient, adapter })
@UseLayer(Shipping)
class ShippingModule {}
```

For outbound middleware, implement `intercept(call)` to return a facade that
routes each intercepted operation through `call(request, send)`. The before
stages can rewrite `request`; `result` runs after the call completes.

A transport that also consumes implements `MessagingAdapter` on the same
class, so both sides share one connection. Take the outbound abstractions
from `@efkit/client`: `MessagingClient` is what an application holds to
publish, and `messagingClient(publish, codec)` builds the standard facade
over a transport's raw `publish`.

See the [`@efkit/client` reference](/api/client/) for registration and
[Write your extension](/extensions/write-your-extension/) for how a module
resolves an adapter.
