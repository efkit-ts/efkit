# @efkit/client-kafka

[![npm](https://img.shields.io/npm/v/@efkit/client-kafka/alpha)](https://www.npmjs.com/package/@efkit/client-kafka)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/client-kafka)

The publishing side of Kafka, for [`@efkit/client`](../client/README.md).

```ts
@UseClient({ token: OrdersClient, adapter: kafkaClient({ connection }) })
```

`kafkaClient({ connection, producer?, codec? }, token?)` returns an adapter definition whose
`KafkaClientAdapter` implements `ClientAdapter<MessagingClient>`. Install this package and
`@efkit/client` to publish without a consumer: no group, subscription or topic is created.

`connection` accepts a KafkaJS `Kafka` factory or a visible class, typed symbol or Effect key for
it, and is never disposed. The producer connects on the first publish and disconnects when the
adapter's scope closes. A failed connect keeps its original error and is retried by the next
publish. `client.publish({ destination, type, data, key?, headers? })` wraps the publication in a
CloudEvents 1.0 envelope, encodes it with `codec` (JSON by default) and sends it to the topic
`destination`.

To consume and publish over one connection, use `kafka()` from
[`@efkit/messaging-kafka`](../../messaging/messaging-kafka/README.md); its `KafkaAdapter` builds on
`KafkaClientAdapter`. See [the runnable example](../../../examples/example-kafka/README.md).
