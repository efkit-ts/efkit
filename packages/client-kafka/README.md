# @effex/client-kafka

`kafkaPublisher({ connection, producer?, codec? })` returns an outbound
`ClientDefinition`. Install this package and `@effex/client`; it has no runtime
dependency on messaging or its Kafka consumer adapter.

`connection` accepts a KafkaJS `Kafka` factory or a visible class, typed symbol or
Effect key for that factory. A producer child is connected and finalized
independently. No consumer, group, subscription or topic registration is created.
The caller's factory is never disposed.

Without a codec, `publish` accepts KafkaJS `ProducerRecord`. With
`codec: { encode(payload) }`, it accepts `{ topic, payload, key? }` and preserves
the payload's inferred type. Encoding and send failures retain their identity.

See [the runnable two-client example](../../apps/example-kafka/README.md).
