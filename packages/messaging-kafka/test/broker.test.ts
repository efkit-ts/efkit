import { randomUUID } from "node:crypto";
import { createApplication, createModuleApplication } from "@effex/app";
import { Module, UseLayer, createToken } from "@effex/core";
import { On } from "@effex/events";
import { JsonMessageCodec, UseMessaging } from "@effex/messaging";
import { Cause, Deferred, Effect, Exit, Schedule } from "effect";
import { Kafka, logLevel } from "kafkajs";
import { describe, expect, it } from "vitest";
import { KafkaMessagingAdapter } from "../src/index.js";
import type { MessagingAdapter, MessagingClient } from "@effex/messaging";
import type { KafkaMessagingEventContext } from "../src/index.js";

const broker = process.env.EFFEX_TEST_KAFKA_BROKER;

describe.skipIf(!broker)("Kafka broker integration", () => {
  it("publishes, dispatches Kafka context, and commits after successful handling", async () => {
    if (!broker) {
      throw new Error("Missing test broker");
    }
    const topic = `effex-success-${randomUUID()}`;
    const groupId = `effex-group-${randomUUID()}`;
    const kafka = new Kafka({ brokers: [broker], logLevel: logLevel.NOTHING });
    const admin = kafka.admin();
    await admin.connect();
    try {
      await admin.createTopics({ topics: [{ topic, numPartitions: 1, replicationFactor: 1 }] });
      const received = Deferred.makeUnsafe<KafkaMessagingEventContext>();
      const Adapter = createToken<MessagingAdapter>("kafka-adapter");
      const Client = createToken<MessagingClient>("orders-client");
      @On({ eventName: "order" })
      class Handler {
        handle(context: KafkaMessagingEventContext) {
          Deferred.doneUnsafe(received, Effect.succeed(context));
        }
      }
      @Module()
      @UseLayer({
        token: Adapter,
        useEffect: () =>
          KafkaMessagingAdapter.make({
            kafka: { brokers: [broker], logLevel: logLevel.NOTHING },
            consumer: { groupId },
            topics: [topic],
            fromBeginning: true,
          }),
      })
      @UseMessaging({
        adapter: Adapter,
        client: Client,
        handlers: [Handler],
        codec: JsonMessageCodec,
      })
      class Root {}
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const app = yield* createModuleApplication(Root);
            yield* app.get(Client).publish({ destination: topic, payload: { eventName: "order" } });
            const context = yield* Deferred.await(received).pipe(Effect.timeout("20 seconds"));
            expect(context.record.topic).toBe(topic);
            expect(context.record.partition).toBe(0);
            expect(context.record.offset).toBe("0");
            yield* Effect.retry(
              // @effect-diagnostics-next-line unknownInEffectCatch:off
              Effect.tryPromise({
                try: async () => {
                  const offsets = await admin.fetchOffsets({ groupId, topics: [topic] });
                  expect(offsets[0]?.partitions[0]?.offset).toBe("1");
                },
                catch: (error) => error,
              }),
              { times: 50, schedule: Schedule.spaced("100 millis") },
            );
          }),
        ),
      );
    } finally {
      await admin.deleteTopics({ topics: [topic] });
      await admin.disconnect();
    }
  }, 30_000);

  it("stops on the first failed dispatch without committing the failed record", async () => {
    if (!broker) {
      throw new Error("Missing test broker");
    }
    const topic = `effex-failure-${randomUUID()}`;
    const groupId = `effex-group-${randomUUID()}`;
    const kafka = new Kafka({ brokers: [broker], logLevel: logLevel.NOTHING });
    const admin = kafka.admin();
    const producer = kafka.producer();
    const controller = new AbortController();
    await admin.connect();
    try {
      await admin.createTopics({ topics: [{ topic, numPartitions: 1, replicationFactor: 1 }] });
      await producer.connect();
      const ready = Deferred.makeUnsafe<void>();
      const failure = new Error("handler failed");
      let attempts = 0;
      const Adapter = createToken<MessagingAdapter>("kafka-adapter");
      const Client = createToken<MessagingClient>("client");
      @On({ eventName: "order" })
      class Handler {
        handle() {
          attempts++;
          throw failure;
        }
      }
      @Module()
      @UseLayer({
        token: Adapter,
        useEffect: () =>
          KafkaMessagingAdapter.make({
            kafka: { brokers: [broker], logLevel: logLevel.NOTHING },
            consumer: { groupId },
            topics: [topic],
            fromBeginning: true,
          }),
      })
      @UseMessaging({
        adapter: Adapter,
        client: Client,
        handlers: [Handler],
        codec: JsonMessageCodec,
      })
      class Root {
        onStartupReady() {
          Deferred.doneUnsafe(ready, Effect.void);
        }
      }
      const running = Effect.runPromiseExit(createApplication(Root), { signal: controller.signal });
      await Effect.runPromise(Deferred.await(ready).pipe(Effect.timeout("20 seconds")));
      await producer.send({ topic, messages: [{ value: '{"eventName":"order"}' }] });
      const exit = await running;
      expect(Exit.isFailure(exit)).toBe(true);
      if (Exit.isFailure(exit)) {
        expect(Cause.squash(exit.cause)).toBe(failure);
      }
      expect(attempts).toBe(1);
      const offsets = await admin.fetchOffsets({ groupId, topics: [topic] });
      expect(offsets[0]?.partitions[0]?.offset).toBe("-1");
    } finally {
      controller.abort();
      await producer.disconnect();
      await admin.deleteTopics({ topics: [topic] });
      await admin.disconnect();
    }
  }, 30_000);

  it("interrupts in-flight handlers on shutdown without committing their records", async () => {
    if (!broker) {
      throw new Error("Missing test broker");
    }
    const topic = `effex-shutdown-${randomUUID()}`;
    const groupId = `effex-group-${randomUUID()}`;
    const kafka = new Kafka({ brokers: [broker], logLevel: logLevel.NOTHING });
    const admin = kafka.admin();
    const producer = kafka.producer();
    const controller = new AbortController();
    await admin.connect();
    try {
      await admin.createTopics({ topics: [{ topic, numPartitions: 1, replicationFactor: 1 }] });
      await producer.connect();
      const ready = Deferred.makeUnsafe<void>();
      const entered = Deferred.makeUnsafe<void>();
      let interrupted = false;
      const Adapter = createToken<MessagingAdapter>("kafka-adapter");
      const Client = createToken<MessagingClient>("client");
      @On({ eventName: "order" })
      class Handler {
        handle() {
          return Effect.andThen(Deferred.succeed(entered, undefined), Effect.never).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                interrupted = true;
              }),
            ),
          );
        }
      }
      @Module()
      @UseLayer({
        token: Adapter,
        useEffect: () =>
          KafkaMessagingAdapter.make({
            kafka: { brokers: [broker], logLevel: logLevel.NOTHING },
            consumer: { groupId },
            topics: [topic],
            fromBeginning: true,
          }),
      })
      @UseMessaging({
        adapter: Adapter,
        client: Client,
        handlers: [Handler],
        codec: JsonMessageCodec,
      })
      class Root {
        onStartupReady() {
          Deferred.doneUnsafe(ready, Effect.void);
        }
      }
      const running = Effect.runPromiseExit(createApplication(Root), { signal: controller.signal });
      await Effect.runPromise(Deferred.await(ready).pipe(Effect.timeout("20 seconds")));
      await producer.send({ topic, messages: [{ value: '{"eventName":"order"}' }] });
      await Effect.runPromise(Deferred.await(entered).pipe(Effect.timeout("20 seconds")));
      controller.abort();
      const exit = await running;
      expect(Exit.isFailure(exit)).toBe(true);
      expect(interrupted).toBe(true);
      const offsets = await admin.fetchOffsets({ groupId, topics: [topic] });
      expect(offsets[0]?.partitions[0]?.offset).toBe("-1");
    } finally {
      controller.abort();
      await producer.disconnect();
      await admin.deleteTopics({ topics: [topic] });
      await admin.disconnect();
    }
  }, 30_000);
});
