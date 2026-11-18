import { Effect, Exit } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
    value: Buffer.from("value"),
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
  it("publishes, dispatches Kafka metadata and commits only after processing", async () => {
    const calls: string[] = [];
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaMessagingAdapter.make(options);
          yield* adapter.publish({ destination: "orders", value: "published", key: "key" });
          yield* Effect.asVoid(
            adapter.consume((record) =>
              Effect.sync(() => {
                expect(record.destination).toBe("orders");
                expect(record.value).toEqual(Buffer.from("value"));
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
      messages: [{ value: "published", key: "key" }],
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

  it("reports offset commit failure after successful handling", async () => {
    const failure = new Error("commit failed");
    fake.consumer.commitOffsets.mockRejectedValueOnce(failure);
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaMessagingAdapter.make(options);
          const lifetime = yield* adapter.consume(() => Effect.void);
          yield* Effect.exit(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({
              try: () => fake.deliver(message),
              catch: (error) => error,
            }),
          );
          expect(yield* Effect.flip(lifetime)).toBe(failure);
        }),
      ),
    );
  });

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
