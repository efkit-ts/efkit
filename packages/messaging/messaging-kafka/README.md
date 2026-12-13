# @efkit/messaging-kafka

[![npm](https://img.shields.io/npm/v/@efkit/messaging-kafka/alpha)](https://www.npmjs.com/package/@efkit/messaging-kafka)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/messaging/messaging-kafka)

KafkaJS adapter for [`@efkit/messaging`](../messaging/README.md) and
[`@efkit/client`](../../extensions/client/README.md). One `KafkaAdapter` consumes (`MessagingAdapter`)
and publishes (`ClientAdapter`) over one connection. Its publishing side is
[`@efkit/client-kafka`](../../extensions/client-kafka/README.md)'s `KafkaClientAdapter`; install that alone to publish
without consuming:

```ts
import { UseClient } from "@efkit/client";
import { UseMessaging } from "@efkit/messaging";
import { kafka } from "@efkit/messaging-kafka";

const orders = kafka({ connection, groupId: "orders-worker", topics: ["orders"] });

@UseMessaging({ adapter: orders, handlers: [OrderHandler] })
@UseClient({ token: OrdersClient, adapter: orders.token })
class OrdersFeature {}
```

`kafka({ connection, groupId?, topics?, fromBeginning?, consumer?, producer?, codec? }, token?)`
returns an adapter definition: its provider builds a `KafkaAdapter` under `token`, or a generated
one. Pass the definition to one decorator and its `token` to the other, so it registers once.
`connection` is an actual KafkaJS factory or a visible class, typed symbol or Effect key for it,
and is never disposed by the adapter. `codec` (JSON by default) serves both directions.

Each side connects on first use and lives as long as the adapter:

- **Consume.** Needs `groupId` and `topics`. The consumer connects when consuming starts, and is
  stopped and disconnected on release.
- **Publish.** `client.publish({ destination, type, data, key?, headers? })` connects the producer on
  the first call and disconnects it on release. A failed connect is disconnected, reports the
  original error and is retried by the next publish.

So an app that only publishes leaves `groupId` and `topics` unset and never opens a consumer, and
an application started with `app: { cli: { enable: true } }` connects neither side. The cost of lazy connection is that a
publish-only app finds a broker problem on its first publish, not at startup.

For tests or custom wiring, `KafkaAdapter.make(kafka, options)` builds the adapter directly.
See [the runnable shared-token/direct-instance example](../../../examples/example-kafka/README.md).

Configuration uses KafkaJS `ProducerConfig` and `ConsumerConfig`, with a nonempty
topic list and optional `fromBeginning`. The adapter disables KafkaJS consumer restart after failure; it cannot be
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

The integration tests are skipped unless `EFKIT_TEST_KAFKA_BROKER` is set.
They create and delete uniquely named topics and consumer groups, so use a
dedicated test broker, not a production cluster.

```sh
docker compose -p efkit-messaging-test -f packages/messaging/messaging-kafka/docker-compose.test.yml up -d --wait
EFKIT_TEST_KAFKA_BROKER=127.0.0.1:19092 pnpm exec vitest run packages/messaging/messaging-kafka/test/broker.test.ts
docker compose -p efkit-messaging-test -f packages/messaging/messaging-kafka/docker-compose.test.yml down
```

The Compose service binds Kafka only to loopback and is intended for local
testing. Its data is ephemeral and it has no authentication or encryption.
