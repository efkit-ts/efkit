import { createApplication } from "@effex/app";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { LifecycleRunner } from "@effex/core/contracts";
import { CurrentLifecycleContext } from "@effex/core/runtime";
import { On } from "@effex/events";
import { UseMessaging } from "@effex/messaging";
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventErrorContext } from "@effex/events";
import type {
  MessagingAdapter,
  MessagingClient,
  MessagingDeliveryContext,
  MessagingEventContext,
} from "@effex/messaging";
import type { ConsumerRunConfig, EachMessageHandler, EachMessagePayload } from "kafkajs";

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

import { KafkaMessagingAdapter } from "../src/index.js";

const options = {
  kafka: { brokers: ["localhost:9092"] },
  consumer: { groupId: "test" },
  topics: ["orders"],
};

const message: EachMessagePayload = {
  topic: "orders",
  partition: 2,
  message: {
    key: Buffer.from("key"),
    value: Buffer.from('{"eventName":"value"}'),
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
  it.each(["none", "inner", "outer"] as const)(
    "keeps commit after the complete nested delivery lifecycle (%s cleanup failure)",
    async (failedCleanup) => {
      const calls: string[] = [];
      const failure = new Error(`${failedCleanup} cleanup failed`);
      const reports: EventErrorContext[] = [];
      const ready = Deferred.makeUnsafe<void>();
      const Adapter = createToken<MessagingAdapter>("cleanup-adapter");
      const Client = createToken<MessagingClient>("cleanup-client");
      let outer: MessagingDeliveryContext | undefined;
      let restoreCompile: (() => void) | undefined;
      const release = (scope: "inner" | "outer") =>
        Effect.suspend(() => {
          calls.push(`${scope}.cleanup`);
          return failedCleanup === scope ? Effect.die(failure) : Effect.void;
        });
      if (failedCleanup === "none") {
        fake.consumer.commitOffsets.mockImplementationOnce(async () => {
          expect(calls.at(-1)).toBe("outer.cleanup");
          calls.push("commit");
        });
      }
      @On("value")
      class Process {
        handle(context: MessagingEventContext) {
          return Effect.gen(function* () {
            expect(yield* CurrentLifecycleContext).toBe(context);
            expect(context.parent).toBe(outer);
            expect(context.record).toBe(outer!.record);
            expect(context.metadata.module).toBe(Orders);
            calls.push("handle");
            yield* Effect.addFinalizer(() => release("inner"));
            return "processed";
          });
        }
      }
      class Report {
        handle(context: EventErrorContext) {
          expect(calls.at(-1)).toBe("outer.cleanup");
          reports.push(context);
        }
      }
      @Module()
      @UseLayer({
        token: Adapter,
        inject: [LifecycleRunner],
        useEffect: (runner: LifecycleRunner) => {
          const compile = runner.compile.bind(runner);
          const spy = vi.spyOn(runner, "compile").mockImplementation((definition) =>
            compile({
              ...definition,
              stages: definition.stages.map((stage) =>
                stage.name === "parse"
                  ? {
                      ...stage,
                      hooks: [
                        (context) =>
                          Effect.gen(function* () {
                            expect(yield* CurrentLifecycleContext).toBe(context);
                            outer = context as MessagingDeliveryContext;
                            calls.push("parse");
                            yield* Effect.addFinalizer(() => release("outer"));
                          }),
                        ...stage.hooks,
                      ],
                    }
                  : stage,
              ),
            }),
          );
          restoreCompile = () => spy.mockRestore();
          return KafkaMessagingAdapter.make(options);
        },
      })
      @UseMessaging({
        adapter: Adapter,
        client: Client,
        handlers: [Process],
        defaultErrorHandler: Report,
        codec: {
          encode: () => {
            throw new Error("Inbound deliveries must not encode a publication");
          },
          decode: (bytes) => {
            calls.push("decode");
            return JSON.parse(new TextDecoder().decode(bytes ?? undefined)) as {
              eventName: string;
            };
          },
        },
      })
      class Orders {
        onStartupReady() {
          return Deferred.succeed(ready, undefined).pipe(Effect.asVoid);
        }
      }
      try {
        await Effect.runPromise(
          Effect.scoped(
            Effect.gen(function* () {
              const app = yield* createApplication(Orders).pipe(Effect.forkScoped);
              yield* Deferred.await(ready);
              if (failedCleanup === "none") {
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
      } finally {
        restoreCompile?.();
      }
      expect(calls).toEqual([
        "parse",
        "decode",
        "handle",
        "inner.cleanup",
        "outer.cleanup",
        ...(failedCleanup === "none" ? ["commit"] : []),
      ]);
      expect(fake.consumer.commitOffsets).toHaveBeenCalledTimes(failedCleanup === "none" ? 1 : 0);
      expect(reports.map((report) => [report.input, report.step, report.metadata.module])).toEqual(
        failedCleanup === "none" ? [] : [[failure, "message.dispatch", Orders]],
      );
    },
  );

  it("publishes, dispatches Kafka metadata and commits only after processing", async () => {
    const calls: string[] = [];
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaMessagingAdapter.make(options);
          yield* adapter.publish({
            destination: "orders",
            value: '{"eventName":"published"}',
            key: "key",
          });
          yield* Effect.asVoid(
            adapter.consume((record) =>
              Effect.sync(() => {
                expect(record.destination).toBe("orders");
                expect(record.value).toEqual(Buffer.from('{"eventName":"value"}'));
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
      messages: [{ value: '{"eventName":"published"}', key: "key" }],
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
          const adapter = yield* KafkaMessagingAdapter.make(options);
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
          const adapter = yield* KafkaMessagingAdapter.make(options);
          yield* adapter.publish({
            destination: "binary",
            value: new Uint8Array([0, 255]),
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
          value: Buffer.from([0, 255]),
          key: Buffer.from([254]),
          headers: { values: ["text", Buffer.from([253])] },
        },
      ],
    });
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
      const Client = createToken<MessagingClient>("orders-client");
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
      @UseLayer({ token: Adapter, useEffect: () => KafkaMessagingAdapter.make(options) })
      @UseMessaging({
        adapter: Adapter,
        client: Client,
        handlers: [Process],
        defaultErrorHandler: Report,
        codec: {
          encode: () => null,
          decode: (bytes) =>
            JSON.parse(new TextDecoder().decode(bytes ?? undefined)) as { eventName: string },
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
      ).toEqual([[failure, `message.${step}`, "messaging", Orders]]);
    },
  );

  it("reports an unexpected Kafka consumer crash", async () => {
    const failure = new Error("broker failed");
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaMessagingAdapter.make(options);
          const lifetime = yield* adapter.consume(() => Effect.void);
          fake.crash(failure);
          expect(yield* Effect.flip(lifetime)).toBe(failure);
        }),
      ),
    );
  });
});
