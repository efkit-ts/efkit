import type { MessagingClient } from "@efkit/client";
import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { JsonMessageCodec, UseClient } from "@efkit/client";
import { Module, UseLayer, createToken } from "@efkit/core";
import { On } from "@efkit/events";
import { UseMessaging } from "@efkit/messaging";
import { Cause, Deferred, Effect, Exit, Schedule } from "effect";
import { Kafka, logLevel } from "kafkajs";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { KafkaMessagingEventContext } from "../src/index.js";
import { KafkaAdapter } from "../src/index.js";
import { awaitCoordinator } from "./await-coordinator.js";
import { runUntilDone } from "./run-until-done.js";

/** A structured-mode CloudEvents envelope for the `order` event, as a publisher outside Efkit sends it. */
const orderEvent = JSON.stringify({
  specversion: "1.0",
  id: "order-1",
  source: "orders:test",
  type: "com.efkit.messaging.order",
  time: "2026-12-09T08:42:00.000Z",
  data: {},
});

const broker = process.env.EFKIT_TEST_KAFKA_BROKER;

describe.skipIf(!broker)("Kafka broker integration", () => {
  it("publishes, dispatches Kafka context, and commits after successful handling", async () => {
    if (!broker) {
      throw new Error("Missing test broker");
    }
    const topic = `efkit-success-${randomUUID()}`;
    const groupId = `efkit-group-${randomUUID()}`;
    const kafka = new Kafka({ brokers: [broker], logLevel: logLevel.NOTHING });
    const admin = kafka.admin();
    await admin.connect();
    try {
      await admin.createTopics({ topics: [{ topic, numPartitions: 1, replicationFactor: 1 }] });
      await awaitCoordinator(admin, groupId, topic);
      const received = Deferred.makeUnsafe<KafkaMessagingEventContext>();
      const done = Deferred.makeUnsafe<void>();
      const Adapter = createToken<KafkaAdapter>("kafka-adapter");
      const Client = createToken<MessagingClient>("orders-client");
      @On("order")
      class Handler {
        handle(context: KafkaMessagingEventContext) {
          Deferred.doneUnsafe(received, Effect.succeed(context));
        }
      }
      @Module()
      @UseLayer({
        token: Adapter,
        *use() {
          return yield* KafkaAdapter.make(kafka, {
            groupId,
            topics: [topic],
            fromBeginning: true,
          });
        },
      })
      @UseMessaging({
        adapter: Adapter,
        handlers: [Handler],
        codec: JsonMessageCodec,
      })
      @UseClient({ token: Client, adapter: Adapter })
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            yield* module.get(Client).publish({ destination: topic, type: "order", data: {} });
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
            yield* Deferred.succeed(done, undefined);
          });
        }
      }
      await Effect.runPromise(runUntilDone(createApplication(Root), done));
    } finally {
      await admin.deleteTopics({ topics: [topic] });
      await admin.disconnect();
    }
  }, 30_000);

  it("stops on the first failed dispatch without committing the failed record", async () => {
    if (!broker) {
      throw new Error("Missing test broker");
    }
    const topic = `efkit-failure-${randomUUID()}`;
    const groupId = `efkit-group-${randomUUID()}`;
    const kafka = new Kafka({ brokers: [broker], logLevel: logLevel.NOTHING });
    const admin = kafka.admin();
    const producer = kafka.producer();
    const controller = new AbortController();
    await admin.connect();
    try {
      await admin.createTopics({ topics: [{ topic, numPartitions: 1, replicationFactor: 1 }] });
      await awaitCoordinator(admin, groupId, topic);
      await producer.connect();
      const ready = Deferred.makeUnsafe<void>();
      const failure = new Error("handler failed");
      let attempts = 0;
      const Adapter = createToken<KafkaAdapter>("kafka-adapter");
      @On("order")
      class Handler {
        handle() {
          attempts++;
          throw failure;
        }
      }
      @Module()
      @UseLayer({
        token: Adapter,
        *use() {
          return yield* KafkaAdapter.make(kafka, {
            groupId,
            topics: [topic],
            fromBeginning: true,
          });
        },
      })
      @UseMessaging({
        adapter: Adapter,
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
      await producer.send({ topic, messages: [{ value: orderEvent }] });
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
    const topic = `efkit-shutdown-${randomUUID()}`;
    const groupId = `efkit-group-${randomUUID()}`;
    const kafka = new Kafka({ brokers: [broker], logLevel: logLevel.NOTHING });
    const admin = kafka.admin();
    const producer = kafka.producer();
    const controller = new AbortController();
    await admin.connect();
    try {
      await admin.createTopics({ topics: [{ topic, numPartitions: 1, replicationFactor: 1 }] });
      await awaitCoordinator(admin, groupId, topic);
      await producer.connect();
      const ready = Deferred.makeUnsafe<void>();
      const entered = Deferred.makeUnsafe<void>();
      let interrupted = false;
      const Adapter = createToken<KafkaAdapter>("kafka-adapter");
      @On("order")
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
        *use() {
          return yield* KafkaAdapter.make(kafka, {
            groupId,
            topics: [topic],
            fromBeginning: true,
          });
        },
      })
      @UseMessaging({
        adapter: Adapter,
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
      await producer.send({ topic, messages: [{ value: orderEvent }] });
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
