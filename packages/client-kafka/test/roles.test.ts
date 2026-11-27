import type { MessagingEventContext } from "@effex/messaging";
import { createModuleApplication } from "@effex/app";
import { UseClient } from "@effex/client";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { OnMessage, UseMessaging } from "@effex/messaging";
import { kafkaConsumer } from "@effex/messaging-kafka";
import { Context, Deferred, Effect, Schedule } from "effect";
import { Kafka, logLevel } from "kafkajs";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { KafkaPublisher } from "../src/index.js";
import { kafkaPublisher } from "../src/index.js";

function driver() {
  const kafka = new Kafka({ brokers: ["localhost:9092"] });
  const producer = kafka.producer();
  vi.spyOn(producer, "connect").mockResolvedValue();
  const producerDisconnect = vi.spyOn(producer, "disconnect").mockResolvedValue();
  const producerSend = vi.spyOn(producer, "send").mockResolvedValue([]);
  const consumer = kafka.consumer({ groupId: "mock" });
  const consumerConnect = vi.spyOn(consumer, "connect").mockResolvedValue();
  const consumerDisconnect = vi.spyOn(consumer, "disconnect").mockResolvedValue();
  vi.spyOn(consumer, "subscribe").mockResolvedValue();
  vi.spyOn(consumer, "run").mockResolvedValue();
  const consumerStop = vi.spyOn(consumer, "stop").mockResolvedValue();
  const produce = vi.spyOn(kafka, "producer").mockReturnValue(producer);
  const consume = vi.spyOn(kafka, "consumer").mockReturnValue(consumer);
  return {
    kafka,
    producer,
    producerSend,
    consumer,
    produce,
    consume,
    producerDisconnect,
    consumerConnect,
    consumerDisconnect,
    consumerStop,
  };
}

describe("Kafka roles and connection identity", () => {
  it.each(["symbol", "key", "class", "instance"] as const)(
    "shares the exact %s connection while acquiring independent producer and consumer children",
    async (kind) => {
      const { kafka, produce, consume, producerDisconnect, consumerDisconnect, consumerStop } =
        driver();
      const Shared = createToken<Kafka>("sharedKafka");
      class DriverKey extends Context.Service<DriverKey, Kafka>()("kafka-key") {}
      const connection =
        kind === "symbol" ? Shared : kind === "key" ? DriverKey : kind === "class" ? Kafka : kafka;
      const publisher = createToken<KafkaPublisher>("publisher");
      @Module()
      @UseLayer(Shared, kafka)
      @UseLayer(DriverKey, kafka)
      @UseLayer(Kafka, kafka)
      @UseClient({ token: publisher, client: kafkaPublisher({ connection }) })
      @UseMessaging({
        server: kafkaConsumer({ connection, groupId: "test", topics: ["events"] }),
        handlers: [],
      })
      class Root {}
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const app = yield* createModuleApplication(Root);
            yield* app.get(publisher).publish({ topic: "events", messages: [{ value: "hello" }] });
            expect(produce.mock.contexts).toEqual([kafka]);
            expect(consume.mock.contexts).toEqual([kafka]);
          }),
        ),
      );
      expect(producerDisconnect).toHaveBeenCalledOnce();
      expect(consumerDisconnect).toHaveBeenCalledOnce();
      expect(consumerStop).toHaveBeenCalledOnce();
    },
  );

  it("creates no consumer for a publisher and no producer for a consumer", async () => {
    const outbound = driver();
    const inbound = driver();
    const Client = createToken<KafkaPublisher>("client");
    @Module()
    @UseClient({ token: Client, client: kafkaPublisher({ connection: outbound.kafka }) })
    @UseMessaging({
      server: kafkaConsumer({ connection: inbound.kafka, groupId: "test", topics: ["events"] }),
      handlers: [],
    })
    class Root {}
    await Effect.runPromise(Effect.scoped(createModuleApplication(Root)));
    expect(outbound.consume).not.toHaveBeenCalled();
    expect(inbound.produce).not.toHaveBeenCalled();
  });

  const broker = process.env.EFFEX_TEST_KAFKA_BROKER;

  describe.skipIf(!broker)("live separated Kafka roles", () => {
    it.each([false, true])(
      "publishes and consumes through a shared connection (token: %s)",
      async (token) => {
        if (!broker) {
          throw new Error("Missing test broker");
        }
        const topic = `effex-roles-${randomUUID()}`;
        const groupId = `effex-group-${randomUUID()}`;
        const kafka = new Kafka({ brokers: [broker], logLevel: logLevel.NOTHING });
        const connection = createToken<Kafka>("connection");
        const publisher = createToken<KafkaPublisher>("publisher");
        const shared = token ? connection : kafka;
        const received = Deferred.makeUnsafe<MessagingEventContext>();
        const admin = kafka.admin();
        @OnMessage("created")
        class Handler {
          handle(context: MessagingEventContext) {
            Deferred.doneUnsafe(received, Effect.succeed(context));
          }
        }
        @Module()
        @UseLayer(connection, kafka)
        @UseClient({ token: publisher, client: kafkaPublisher({ connection: shared }) })
        @UseMessaging({
          server: kafkaConsumer({
            connection: shared,
            groupId,
            topics: [topic],
            fromBeginning: true,
          }),
          handlers: [Handler],
        })
        class Root {}
        await admin.connect();
        try {
          await admin.createTopics({ topics: [{ topic, numPartitions: 1, replicationFactor: 1 }] });
          await Effect.runPromise(
            Effect.scoped(
              Effect.gen(function* () {
                const app = yield* createModuleApplication(Root);
                yield* app.get(publisher).publish({
                  topic,
                  messages: [{ value: '{"eventName":"created","name":"Ada"}' }],
                });
                const context = yield* Deferred.await(received).pipe(Effect.timeout("20 seconds"));
                expect(context.metadata.eventName).toBe("messaging:created");
                expect(context.metadata.module).toBe(Root);
                expect(context.parent).toBeUndefined();
                expect(context.record.destination).toBe(topic);
                expect(context.message).toEqual({ eventName: "created", name: "Ada" });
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
      },
      30_000,
    );
  });

  it("exposes only publication, encodes typed payloads and preserves send failures", async () => {
    const { kafka, producerSend: send, consume } = driver();
    const error = new Error("send failed");
    const definition = kafkaPublisher({
      connection: kafka,
      codec: {
        encode: (payload: { name: string }) => JSON.stringify(payload),
      },
    });
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* definition.acquire();
          expect(Object.keys(client)).toEqual(["publish"]);
          yield* client.publish({ topic: "orders", payload: { name: "Ada" } });
          expect(send).toHaveBeenCalledWith({
            topic: "orders",
            messages: [{ value: '{"name":"Ada"}' }],
          });
          send.mockRejectedValueOnce(error);
          const result = yield* Effect.exit(
            client.publish({ topic: "orders", payload: { name: "Ada" } }),
          );
          if (result._tag !== "Failure") {
            throw new Error("Expected send failure");
          }
          expect(
            result.cause.reasons.some((reason) => "error" in reason && reason.error === error),
          ).toBe(true);
        }),
      ),
    );
    expect(consume).not.toHaveBeenCalled();
    const Invalid = createToken<string>("not-kafka");
    // @ts-expect-error A string-valued token cannot supply the Kafka factory.
    kafkaPublisher({ connection: Invalid });
  });

  it("validates missing and invisible tokens before opening children", async () => {
    const { kafka, produce } = driver();
    const Shared = createToken<Kafka>("inaccessible");
    const Client = createToken<KafkaPublisher>("client");
    @Module()
    @UseLayer(Shared, kafka)
    class Sibling {}
    @Module()
    @UseClient({ token: Client, client: kafkaPublisher({ connection: Shared }) })
    class Feature {}
    @Module()
    @UseModule(Sibling)
    @UseModule(Feature)
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow();
    @Module()
    @UseClient({ token: Client, client: kafkaPublisher({ connection: Shared }) })
    class Missing {}
    await expect(
      Effect.runPromise(Effect.scoped(createModuleApplication(Missing))),
    ).rejects.toThrow();
    expect(produce).not.toHaveBeenCalled();
    // @ts-expect-error Not a Kafka instance or token.
    expect(() => kafkaPublisher({ connection: {} })).toThrow(TypeError);
    // @ts-expect-error Consumer connections are Kafka factories.
    expect(() => kafkaConsumer({ connection: {}, groupId: "x", topics: ["x"] })).toThrow(TypeError);
  });

  it("rolls back connected children when a later acquisition fails with the original error", async () => {
    const { kafka, consumerConnect, producerDisconnect, consumerDisconnect } = driver();
    const error = new Error("consumer connect failed");
    consumerConnect.mockRejectedValue(error);
    const Client = createToken<KafkaPublisher>("rollback-client");
    @Module()
    @UseClient({ token: Client, client: kafkaPublisher({ connection: kafka }) })
    @UseMessaging({
      server: kafkaConsumer({ connection: kafka, groupId: "test", topics: ["events"] }),
      handlers: [],
    })
    class Root {}
    const result = await Effect.runPromise(
      Effect.exit(Effect.scoped(createModuleApplication(Root))),
    );
    expect(result._tag).toBe("Failure");
    if (result._tag === "Failure") {
      expect(
        result.cause.reasons.some((reason) => "error" in reason && reason.error === error),
      ).toBe(true);
    }
    expect(consumerDisconnect).toHaveBeenCalledOnce();
    expect(producerDisconnect).toHaveBeenCalledOnce();
  });
});
