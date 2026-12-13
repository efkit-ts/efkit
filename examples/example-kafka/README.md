# Kafka client and consumer

One explicit `MessagingClient` is injected into `PublisherService`. It publishes
the order and the audit record through one producer. The producer and the
consumer share the exact KafkaJS factory, but own separate children.
The Kafka instance itself is externally owned and is never closed by Efkit.

With a local broker, create the two topics before starting the app:

```sh
kafka-topics --bootstrap-server 127.0.0.1:9092 --create --if-not-exists \
  --topic efkit-orders --partitions 1 --replication-factor 1
kafka-topics --bootstrap-server 127.0.0.1:9092 --create --if-not-exists \
  --topic efkit-audit --partitions 1 --replication-factor 1
pnpm build
pnpm --filter @efkit/example-kafka build
KAFKA_BROKERS=127.0.0.1:9092 pnpm --filter @efkit/example-kafka start
# Or pass the identical driver instance directly instead of its sharedKafka token:
KAFKA_DIRECT_INSTANCE=1 pnpm --filter @efkit/example-kafka start
```

`KAFKA_GROUP` changes the consumer group, which defaults to `efkit-example`.
`KAFKA_BROKERS` is a comma-separated list that defaults to `127.0.0.1:9092`.
[main.ts](./src/main.ts) reads both with `Config`; an empty broker entry, including an
empty `KAFKA_BROKERS`, fails before the driver is created instead of selecting the
default. Startup publishes an order and a separate
audit record. The order handler logs its schema-validated payload.
New groups read from the beginning so the startup publication is not missed.
The order envelope names `created`; `@OnMessage("created")` declares the common
`messaging:created` identity. The configured `handlers`, not a Kafka namespace,
select the consumer module.
Ctrl+C closes the producer/consumer children.

Generate AsyncAPI without connecting to a broker:

```sh
pnpm --filter @efkit/example-kafka schema
```

The document is written to `schemas/all/asyncapi.json`.

Tests verify driver identity and role isolation using mocked child operations.
Run the live token/instance, dispatch, commit and cancellation proofs against
your broker with `EFKIT_TEST_KAFKA_BROKER`:

```sh
EFKIT_TEST_KAFKA_BROKER=127.0.0.1:9092 pnpm exec vitest run \
  packages/messaging/messaging-kafka/test/broker.test.ts
```
