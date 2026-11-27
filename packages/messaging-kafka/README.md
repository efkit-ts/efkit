# @effex/messaging-kafka

`kafkaConsumer({ connection, groupId, topics, consumer?, codec?, envelope?,
fromBeginning? })` is the consumer-only server definition for `UseMessaging`.
`connection` is an actual KafkaJS factory or a visible class, typed symbol or
Effect key for it. Only a consumer child is connected; it is stopped and
disconnected on release. The caller's Kafka factory is never disposed.

Use `@effex/client-kafka` separately for publication. It can share the exact
factory token or supplied instance without sharing producer/consumer lifetimes.
The legacy `KafkaMessagingAdapter.make` remains compatible.
See [the runnable shared-token/direct-instance example](../../apps/example-kafka/README.md).

KafkaJS adapter for [`@effex/messaging`](../messaging/README.md). It connects a
producer and consumer through an Effect-scoped provider:

```ts
import type { MessagingAdapter } from "@effex/messaging";
import type { KafkaMessagingOptions } from "@effex/messaging-kafka";
import { UseLayer, createToken } from "@effex/core";
import { KafkaMessagingAdapter } from "@effex/messaging-kafka";

const OrdersAdapter = createToken<MessagingAdapter>("orders-adapter");
const KafkaOptions = createToken<KafkaMessagingOptions>("kafka-options");

@UseLayer(KafkaOptions, {
  kafka: { brokers: ["localhost:9092"], clientId: "orders" },
  consumer: { groupId: "orders-worker" },
  topics: ["orders"],
})
@UseLayer({
  token: OrdersAdapter,
  inject: [KafkaOptions],
  useEffect: (options: KafkaMessagingOptions) => KafkaMessagingAdapter.make(options),
})
@UseMessaging({ adapter: OrdersAdapter, client: OrdersClient, codec, handlers: [OrderHandler] })
class OrdersFeature {}
```

This continues the complete module, client, codec and handler example in the
messaging README. Configuration uses KafkaJS `KafkaConfig`, `ProducerConfig`
and `ConsumerConfig`, with a nonempty topic list and optional `fromBeginning`.
The adapter disables KafkaJS consumer restart after failure; it cannot be
overridden through its options.

The generic publication's `destination` is the Kafka topic. Keys and headers
are passed to KafkaJS; headers may contain strings, bytes or arrays of these.
`KafkaMessagingEventContext<T>` extends the generic context, with `record.topic`,
`partition`, `offset`, `timestamp`, `key`, `headers`, and a `heartbeat` Effect.
Long-running handlers should heartbeat as needed for their Kafka session.

Automatic offset commits are disabled. Only after the complete outer delivery
event and nested message event succeed, including both scopes' finalizers, the
adapter commits the next offset for that partition. Commit is protected
adapter-owned work, never a user-editable lifecycle stage. Decode or dispatch failure,
commit failure, interruption and shutdown stop processing without committing
the failed record. Earlier successful records can already be committed.
Delivery is at least once, not exactly once: a crash after a handler succeeds
but before its offset is committed can result in redelivery. Handlers should
be idempotent. There is no automatic dead-letter topic or transaction.

An offset-commit failure is reported once to the module that registered the
consumer (`source: "messaging"`, `step: "message.commit"`) and still fails both
the delivery and the consumer lifetime. The commit is timed within the same
record as dispatch. There is no automatic delivery retry: decode, dispatch,
outer cleanup and commit are not replayed. Kafka does not report an
already failed dispatch again or commit its offset. An error handler failure
does not recursively dispatch another error.

KafkaJS 2.2.4 emitted a `TimeoutNegativeWarning` during local testing with
Node.js 24 and Kafka 4.1.1. Its request queue schedules a negative timeout
when idle; assess the resulting timer activity before production use.

## Integration tests

The integration tests are skipped unless `EFFEX_TEST_KAFKA_BROKER` is set.
They create and delete uniquely named topics and consumer groups, so use a
dedicated test broker, not a production cluster.

```sh
docker compose -p effex-messaging-test -f packages/messaging-kafka/docker-compose.test.yml up -d --wait
EFFEX_TEST_KAFKA_BROKER=127.0.0.1:19092 pnpm exec vitest run packages/messaging-kafka/test/broker.test.ts
docker compose -p effex-messaging-test -f packages/messaging-kafka/docker-compose.test.yml down
```

The Compose service binds Kafka only to loopback and is intended for local
testing. Its data is ephemeral and it has no authentication or encryption.
