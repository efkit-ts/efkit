import type { MessagingClient } from "@efkit/client";
import type { ModuleContext } from "@efkit/core";
import type { EventErrorContext } from "@efkit/events";
import type { MessagingAdapter, MessagingEventContext } from "@efkit/messaging";
import type { ConsumerRunConfig, EachMessageHandler, EachMessagePayload } from "kafkajs";
import { createApplication } from "@efkit/app";
import { UseClient } from "@efkit/client";
import { Module, UseLayer, UseModule, createToken, serviceKey } from "@efkit/core";
import { LifecycleRunner } from "@efkit/core/contracts";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { On, CloudEventCodec } from "@efkit/events";
import { UseMessaging } from "@efkit/messaging";
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  let handler: EachMessageHandler | undefined;
  const listeners = new Map<string, (event: unknown) => void>();
  const producer = {
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    send: vi.fn(async () => []),
  };
  const consumer = {
    events: { CRASH: "crash", STOP: "stop" },
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    subscribe: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    commitOffsets: vi.fn(async () => {}),
    run: vi.fn(async (config: ConsumerRunConfig) => {
      handler = config.eachMessage;
    }),
    on: vi.fn((event: string, listener: (event: unknown) => void) => {
      listeners.set(event, listener);
      return () => listeners.delete(event);
    }),
  };
  return {
    producer,
    consumer,
    deliver: (record: EachMessagePayload) => {
      if (!handler) {
        throw new Error("Consumer is not running");
      }
      return handler(record);
    },
    crash: (error: Error) => {
      listeners.get("stop")?.(null);
      listeners.get("crash")?.({ payload: { error } });
    },
    reset: () => {
      handler = undefined;
      listeners.clear();
    },
  };
});

vi.mock("kafkajs", () => ({
  Kafka: class {
    producer() {
      return fake.producer;
    }
    consumer() {
      return fake.consumer;
    }
  },
}));

import { Kafka } from "kafkajs";
import { KafkaAdapter, kafka } from "../src/index.js";
import { runUntilDone } from "./run-until-done.js";

const driver = new Kafka({ brokers: ["localhost:9092"] });
const options = { groupId: "test", topics: ["orders"] };

/** The Kafka record value of one published event: a CloudEvents envelope. */
const envelopeValue = (event: string) =>
  JSON.stringify({
    specversion: "1.0",
    id: "evt-1",
    source: "orders:test",
    type: `com.efkit.messaging.${event}`,
    time: "2026-12-09T08:42:00.000Z",
    data: {},
  });

const message: EachMessagePayload = {
  topic: "orders",
  partition: 2,
  message: {
    key: Buffer.from("key"),
    value: Buffer.from(envelopeValue("value")),
    offset: "9007199254740993",
    timestamp: "42",
    attributes: 0,
    headers: { source: Buffer.from("test") },
  },
  heartbeat: async () => {},
  pause: () => () => {},
};

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
});

describe("Kafka messaging adapter", () => {
  it.each([false, true as const])(
    "commits only after the complete flat processing scope (cleanup fails: %s)",
    async (cleanupFails) => {
      const calls: string[] = [];
      const failure = new Error("cleanup failed");
      const reports: EventErrorContext[] = [];
      const ready = Deferred.makeUnsafe<void>();
      const Adapter = createToken<MessagingAdapter>("cleanup-adapter");
      const release = () =>
        Effect.suspend(() => {
          calls.push("inner.cleanup");
          return cleanupFails ? Effect.die(failure) : Effect.void;
        });
      if (!cleanupFails) {
        fake.consumer.commitOffsets.mockImplementationOnce(async () => {
          expect(calls.at(-1)).toBe("inner.cleanup");
          calls.push("commit");
        });
      }
      @On("value")
      class Process {
        handle(context: MessagingEventContext) {
          return Effect.gen(function* () {
            expect(yield* CurrentLifecycleContext).toBe(context);
            expect(context.parent).toBeUndefined();
            expect(context.payload).toBe(context.message);
            calls.push("handle");
            yield* Effect.addFinalizer(release);
            return "processed";
          });
        }
      }
      class Report {
        handle(context: EventErrorContext) {
          reports.push(context);
        }
      }
      @Module()
      @UseLayer({
        token: Adapter,
        *use() {
          yield* serviceKey(LifecycleRunner);
          return yield* KafkaAdapter.make(driver, options);
        },
      })
      @UseMessaging({
        adapter: Adapter,
        handlers: [Process],
        errorHandlers: [Report],
        codec: {
          encode: () => {
            throw new Error("Inbound deliveries must not encode a publication");
          },
          decode: (bytes) => {
            calls.push("decode");
            return JSON.parse(new TextDecoder().decode(bytes ?? undefined)) as unknown;
          },
        },
      })
      class Orders {
        onStartupReady() {
          return Deferred.succeed(ready, undefined).pipe(Effect.asVoid);
        }
      }
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const app = yield* createApplication(Orders).pipe(Effect.forkScoped);
            yield* Deferred.await(ready);
            if (!cleanupFails) {
              yield* Effect.promise(() => fake.deliver(message));
            } else {
              yield* Effect.promise(() =>
                expect(fake.deliver(message)).rejects.toThrow(failure.message),
              );
              const exit = yield* Fiber.await(app);
              expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(failure);
            }
          }),
        ),
      );
      expect(calls).toEqual([
        "decode",
        "handle",
        "inner.cleanup",
        ...(cleanupFails ? [] : ["commit"]),
      ]);
      expect(fake.consumer.commitOffsets).toHaveBeenCalledTimes(cleanupFails ? 0 : 1);
      expect(reports.map((report) => [report.input, report.step, report.metadata.module])).toEqual(
        cleanupFails ? [[failure, "message.dispatch", Orders]] : [],
      );
    },
  );

  it("publishes, dispatches Kafka metadata and commits only after processing", async () => {
    const calls: string[] = [];
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaAdapter.make(driver, options);
          yield* adapter.client.publish({
            destination: "orders",
            type: "published",
            data: { id: 1 },
            key: "key",
          });
          yield* Effect.asVoid(
            adapter.consume((record) =>
              Effect.sync(() => {
                expect(record.destination).toBe("orders");
                expect(record.value).toEqual(Buffer.from(envelopeValue("value")));
                expect(record).toMatchObject({
                  topic: "orders",
                  partition: 2,
                  offset: "9007199254740993",
                  timestamp: "42",
                });
                expect(fake.consumer.commitOffsets).not.toHaveBeenCalled();
                calls.push("handled");
              }),
            ),
          );
          yield* Effect.promise(() => fake.deliver(message));
          expect(fake.consumer.run).toHaveBeenCalledWith(
            expect.objectContaining({ autoCommit: false }),
          );
          expect(fake.consumer.commitOffsets).toHaveBeenCalledWith([
            { topic: "orders", partition: 2, offset: "9007199254740994" },
          ]);
        }),
      ),
    );
    expect(calls).toEqual(["handled"]);
    expect(fake.producer.send).toHaveBeenCalledWith({
      topic: "orders",
      messages: [{ value: expect.any(String), key: "key" }],
    });
    const [{ messages }] = fake.producer.send.mock.calls[0] as unknown as [
      { messages: { value: string }[] },
    ];
    expect(CloudEventCodec.decode(messages[0]!.value)).toMatchObject({
      type: "com.efkit.messaging.published",
      data: { id: 1 },
    });
    expect(fake.consumer.stop).toHaveBeenCalledOnce();
    expect(fake.consumer.disconnect).toHaveBeenCalledOnce();
    expect(fake.producer.disconnect).toHaveBeenCalledOnce();
  });

  it("does not commit failed messages and reports the original failure", async () => {
    const failure = new Error("handler failed");
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaAdapter.make(driver, options);
          const lifetime = yield* adapter.consume(() => Effect.fail(failure));
          const delivery = yield* Effect.exit(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({
              try: () => fake.deliver(message),
              catch: (error) => error,
            }),
          );
          expect(Exit.isFailure(delivery)).toBe(true);
          expect(yield* Effect.flip(lifetime)).toBe(failure);
          expect(fake.consumer.commitOffsets).not.toHaveBeenCalled();
        }),
      ),
    );
  });

  it("preserves binary payloads, keys and repeated headers", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaAdapter.make(driver, options);
          yield* adapter.client.publish({
            destination: "binary",
            type: "binary",
            data: new Uint8Array([0, 255]),
            key: new Uint8Array([254]),
            headers: { values: ["text", new Uint8Array([253])] },
          });
        }),
      ),
    );
    expect(fake.producer.send).toHaveBeenCalledWith({
      topic: "binary",
      messages: [
        {
          value: expect.any(String),
          key: Buffer.from([254]),
          headers: { values: ["text", Buffer.from([253])] },
        },
      ],
    });
    // Bytes travel as `data_base64` and decode back to the original bytes.
    const [{ messages }] = fake.producer.send.mock.calls[0] as unknown as [
      { messages: { value: string }[] },
    ];
    expect(CloudEventCodec.decode(messages[0]!.value).data).toEqual(new Uint8Array([0, 255]));
  });

  it.each(["dispatch", "commit"] as const)(
    "reports %s failure exactly once to the owning module",
    async (step) => {
      const failure = new Error(`${step} failed`);
      const reports: EventErrorContext[] = [];
      let attempts = 0;
      if (step === "commit") {
        fake.consumer.commitOffsets.mockRejectedValueOnce(failure);
      }
      const ready = Deferred.makeUnsafe<void>();
      const Adapter = createToken<MessagingAdapter>("kafka-adapter");
      @On("value")
      class Process {
        handle() {
          attempts++;
          if (step === "dispatch") {
            throw failure;
          }
        }
      }
      class Report {
        handle(context: EventErrorContext) {
          reports.push(context);
          return "still failed";
        }
      }
      @Module()
      @UseLayer({
        token: Adapter,
        *use() {
          return yield* KafkaAdapter.make(driver, options);
        },
      })
      @UseMessaging({
        adapter: Adapter,
        handlers: [Process],
        errorHandlers: [Report],
        codec: {
          encode: () => null,
          decode: (bytes) => JSON.parse(new TextDecoder().decode(bytes ?? undefined)) as unknown,
        },
      })
      class Orders {}
      @Module()
      @UseModule(Orders)
      class Root {
        onStartupReady() {
          return Deferred.succeed(ready, undefined).pipe(Effect.asVoid);
        }
      }
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const running = yield* createApplication(Root).pipe(Effect.forkScoped);
            yield* Deferred.await(ready);
            yield* Effect.promise(() =>
              expect(fake.deliver(message)).rejects.toThrow(failure.message),
            );
            const exit = yield* Fiber.await(running);
            expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(failure);
          }),
        ),
      );
      expect(attempts).toBe(1);
      expect(fake.consumer.commitOffsets).toHaveBeenCalledTimes(step === "commit" ? 1 : 0);
      expect(
        reports.map((report) => [
          report.input,
          report.step,
          report.metadata.source,
          report.metadata.module,
        ]),
      ).toEqual([
        // A dispatch failure belongs to the event and carries its source; a commit failure to the transport.
        [failure, `message.${step}`, step === "dispatch" ? "orders:test" : "messaging", Orders],
      ]);
    },
  );

  it("reports an unexpected Kafka consumer crash", async () => {
    const failure = new Error("broker failed");
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaAdapter.make(driver, options);
          const lifetime = yield* adapter.consume(() => Effect.void);
          fake.crash(failure);
          expect(yield* Effect.flip(lifetime)).toBe(failure);
        }),
      ),
    );
  });
});

describe("kafka adapter definition", () => {
  it("names the adapter with a generated token unless one is given", () => {
    const connection = createToken<never>("kafka-connection");
    const named = createToken<KafkaAdapter>("named-kafka");
    const options = { connection, groupId: "g", topics: ["orders", /audit-.*/] };
    expect(kafka(options).token).not.toBe(kafka(options).token);
    const definition = kafka(options, named);
    expect(definition.token).toBe(named);
    expect(definition.provider.token).toBe(named);
    expect(definition.channels).toEqual(["orders", "audit-.*"]);
  });
});

describe("one adapter, both capabilities", () => {
  const Client = createToken<MessagingClient>("kafka-client");
  const publication = { destination: "orders", type: "created", data: {} };
  it("connects each side on first use over one shared adapter", async () => {
    const orders = kafka({ connection: driver, ...options });
    const done = Deferred.makeUnsafe<void>();
    @Module()
    @UseMessaging({ adapter: orders, handlers: [] })
    @UseClient({ token: Client, adapter: orders.token })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return Effect.gen(function* () {
          expect(fake.consumer.connect).toHaveBeenCalledOnce();
          expect(fake.producer.connect).not.toHaveBeenCalled();
          const client = module.get(Client);
          yield* client.publish(publication);
          yield* client.publish(publication);
          expect(fake.producer.connect).toHaveBeenCalledOnce();
          expect(fake.producer.send).toHaveBeenCalledTimes(2);
          yield* Deferred.succeed(done, undefined);
        });
      }
    }
    await Effect.runPromise(runUntilDone(createApplication(Root), done));
    expect(fake.consumer.disconnect).toHaveBeenCalledOnce();
    expect(fake.producer.disconnect).toHaveBeenCalledOnce();
  });

  it("connects neither side in cli mode", async () => {
    const orders = kafka({ connection: driver, ...options });
    @Module()
    @UseMessaging({ adapter: orders, handlers: [] })
    @UseClient({ token: Client, adapter: orders.token })
    class Root {}
    await Effect.runPromise(createApplication(Root, { app: { cli: { enable: true } } }));
    expect(fake.consumer.connect).not.toHaveBeenCalled();
    expect(fake.producer.connect).not.toHaveBeenCalled();
  });

  it("refuses to consume without a group and topics", async () => {
    const failure = await Effect.runPromise(
      Effect.flip(
        Effect.scoped(
          Effect.gen(function* () {
            const adapter = yield* KafkaAdapter.make(driver);
            yield* Effect.asVoid(adapter.consume(() => Effect.void));
          }),
        ),
      ),
    );
    expect(failure).toBeInstanceOf(TypeError);
    expect(fake.consumer.connect).not.toHaveBeenCalled();
  });

  it("rejects a connection that is not a Kafka driver", () => {
    // @ts-expect-error Not a Kafka instance or token.
    expect(() => kafka({ connection: {} })).toThrow(TypeError);
  });
});
