# @effex/client

Scoped outbound facades, independent of messaging consumers and RPC servers.

```ts
@UseClient({ token: OrdersPublisher, client: kafkaPublisher({ connection: SharedKafka }) })
@UseClient({ token: AuditPublisher, client: kafkaPublisher({ connection: SharedKafka }) })
```

The token is mandatory. Classes, typed symbols and Effect service keys are
supported; duplicates and missing or invisible dependencies fail composition
before acquisition. Use ordinary `UseLayer` factory injection to receive multiple
facades in a service. See [the Kafka example](../../apps/example-kafka/README.md).

`ClientDefinition<T>` declares `inject` and a scoped `acquire` Effect returning `T`.
The adapter exposes only its supported outbound operations. Finalizers run on
shutdown, interruption and bootstrap rollback. Core remains generic DI.
