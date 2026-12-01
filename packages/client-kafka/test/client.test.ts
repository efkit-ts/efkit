import type { ClientCallContext } from "@effex/client";
import type { MessagingClient, MessagingPublication } from "@effex/messaging";
import { createModuleApplication } from "@effex/app";
import { ClientLifecycle, UseClient } from "@effex/client";
import { Module, UseLayer, UseModule, createToken } from "@effex/core";
import { Middleware, OnStage } from "@effex/events";
import { Context, Effect } from "effect";
import { Kafka } from "kafkajs";
import { describe, expect, it, vi } from "vitest";
import { KafkaClientAdapter, kafkaClient } from "../src/index.js";

function driver() {
  const kafka = new Kafka({ brokers: ["localhost:9092"] });
  const producer = kafka.producer();
  const connect = vi.spyOn(producer, "connect").mockResolvedValue();
  const disconnect = vi.spyOn(producer, "disconnect").mockResolvedValue();
  const send = vi.spyOn(producer, "send").mockResolvedValue([]);
  const produce = vi.spyOn(kafka, "producer").mockReturnValue(producer);
  const consume = vi.spyOn(kafka, "consumer");
  return { kafka, connect, disconnect, send, produce, consume };
}

const Client = createToken<MessagingClient>("kafka-client");
const publication = { destination: "orders", payload: { eventName: "created" } };

describe("Kafka client adapter", () => {
  it.each(["symbol", "key", "class", "instance"] as const)(
    "publishes over the exact %s connection and never creates a consumer",
    async (kind) => {
      const { kafka, produce, consume, connect, disconnect, send } = driver();
      const Shared = createToken<Kafka>("sharedKafka");
      class DriverKey extends Context.Service<DriverKey, Kafka>()("kafka-key") {}
      const connection =
        kind === "symbol" ? Shared : kind === "key" ? DriverKey : kind === "class" ? Kafka : kafka;
      @Module()
      @UseLayer(Shared, kafka)
      @UseLayer(DriverKey, kafka)
      @UseLayer(Kafka, kafka)
      @UseClient({ token: Client, adapter: kafkaClient({ connection }) })
      class Root {}
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const app = yield* createModuleApplication(Root);
            expect(connect).not.toHaveBeenCalled();
            yield* app.get(Client).publish(publication);
            yield* app.get(Client).publish(publication);
            expect(produce.mock.contexts).toEqual([kafka]);
            expect(connect).toHaveBeenCalledOnce();
            expect(send).toHaveBeenCalledWith({
              topic: "orders",
              messages: [{ value: '{"eventName":"created"}' }],
            });
          }),
        ),
      );
      expect(disconnect).toHaveBeenCalledOnce();
      expect(consume).not.toHaveBeenCalled();
    },
  );

  it("keeps the original connect failure, disconnects, and reconnects on the next publish", async () => {
    const { kafka, connect, disconnect, send } = driver();
    const error = new Error("producer connect failed");
    connect.mockRejectedValueOnce(error);
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaClientAdapter.make(kafka);
          expect(yield* Effect.flip(adapter.client.publish(publication))).toBe(error);
          expect(disconnect).toHaveBeenCalledOnce();
          yield* adapter.client.publish(publication);
          expect(send).toHaveBeenCalledOnce();
        }),
      ),
    );
  });

  it("encodes with the adapter codec and preserves send failures", async () => {
    const { kafka, send } = driver();
    const error = new Error("send failed");
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaClientAdapter.make(kafka, {
            codec: {
              encode: (payload: { name: string }) => `name=${payload.name}`,
              decode: () => ({}),
            },
          });
          yield* adapter.client.publish({ destination: "orders", payload: { name: "Ada" } });
          expect(send).toHaveBeenCalledWith({
            topic: "orders",
            messages: [{ value: "name=Ada" }],
          });
          send.mockRejectedValueOnce(error);
          expect(yield* Effect.flip(adapter.client.publish(publication))).toBe(error);
        }),
      ),
    );
  });

  it("preserves binary payloads, keys and repeated headers", async () => {
    const { kafka, send } = driver();
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const adapter = yield* KafkaClientAdapter.make(kafka, {
            codec: { encode: (payload: Uint8Array) => payload, decode: (bytes) => bytes },
          });
          yield* adapter.client.publish({
            destination: "binary",
            payload: new Uint8Array([0, 255]),
            key: new Uint8Array([254]),
            headers: { values: ["text", new Uint8Array([253])] },
          });
        }),
      ),
    );
    expect(send).toHaveBeenCalledWith({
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

  it("validates invisible tokens and non-Kafka connections before opening a producer", async () => {
    const { kafka, produce } = driver();
    const Shared = createToken<Kafka>("inaccessible");
    @Module()
    @UseLayer(Shared, kafka)
    class Sibling {}
    @Module()
    @UseClient({ token: Client, adapter: kafkaClient({ connection: Shared }) })
    class Feature {}
    @Module()
    @UseModule(Sibling)
    @UseModule(Feature)
    class Root {}
    await expect(Effect.runPromise(Effect.scoped(createModuleApplication(Root)))).rejects.toThrow();
    expect(produce).not.toHaveBeenCalled();
    // @ts-expect-error Not a Kafka instance or token.
    expect(() => kafkaClient({ connection: {} })).toThrow(TypeError);
  });

  it("runs outbound middleware on the client lifecycle before the payload is encoded", async () => {
    const { kafka, send } = driver();
    @Middleware()
    class Stamp {
      @OnStage(ClientLifecycle, "auth")
      auth(context: ClientCallContext<MessagingPublication>) {
        context.request = { ...context.request, headers: { authorization: "Bearer t" } };
      }

      @OnStage(ClientLifecycle, "envelope")
      envelope(context: ClientCallContext<MessagingPublication>) {
        context.request = {
          ...context.request,
          payload: { eventName: "created", data: context.request.payload },
        };
      }
    }
    @Module()
    @UseClient({
      token: Client,
      adapter: kafkaClient({ connection: kafka }),
      middleware: [Stamp],
    })
    class Root {}
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const app = yield* createModuleApplication(Root);
          yield* app.get(Client).publish({ destination: "orders", payload: { id: 1 } });
        }),
      ),
    );
    expect(send).toHaveBeenCalledWith({
      topic: "orders",
      messages: [
        {
          value: '{"eventName":"created","data":{"id":1}}',
          headers: { authorization: "Bearer t" },
        },
      ],
    });
  });
});
