# @effex/client-kafka

The publishing side of Kafka, for [`@effex/client`](../client/README.md).

```ts
@UseClient({ token: OrdersClient, adapter: kafkaClient({ connection }) })
```

`kafkaClient({ connection, producer?, codec? }, token?)` returns an adapter definition whose
`KafkaClientAdapter` implements `ClientAdapter<MessagingClient>`. Install this package and
`@effex/client` to publish without a consumer: no group, subscription or topic is created.

`connection` accepts a KafkaJS `Kafka` factory or a visible class, typed symbol or Effect key for
it, and is never disposed. The producer connects on the first publish and disconnects when the
adapter's scope closes. A failed connect keeps its original error and is retried by the next
publish. `client.publish({ destination, payload, key?, headers? })` encodes `payload` with `codec`
(JSON by default) and sends it to the topic `destination`.

To consume and publish over one connection, use `kafka()` from
[`@effex/messaging-kafka`](../messaging-kafka/README.md); its `KafkaAdapter` builds on
`KafkaClientAdapter`. See [the runnable example](../../apps/example-kafka/README.md).
