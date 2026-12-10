import type { ClientCallContext, MessagingClient, MessagingPublication } from "@efkit/client";
import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { ClientLifecycle, UseClient } from "@efkit/client";
import { Module, UseLayer, UseModule, createToken } from "@efkit/core";
import { CloudEventCodec, Middleware, OnStage } from "@efkit/events";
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
const publication = { destination: "orders", type: "created", data: { id: 1 } };

/** The envelope a publication became: the single message the producer sent. */
function sentEnvelope(send: { mock: { calls: unknown[][] } }, call = 0) {
  const [{ messages }] = send.mock.calls[call] as [{ messages: { value: string }[] }];
  return CloudEventCodec.decode(messages[0]!.value);
}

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
      class Root {
        onApplicationExecute(module: ModuleContext) {
          return Effect.gen(function* () {
            expect(connect).not.toHaveBeenCalled();
            yield* module.get(Client).publish(publication);
            yield* module.get(Client).publish(publication);
            expect(produce.mock.contexts).toEqual([kafka]);
            expect(connect).toHaveBeenCalledOnce();
            expect(send).toHaveBeenCalledWith({
              topic: "orders",
              messages: [{ value: expect.any(String) }],
            });
            // A publication is a CloudEvents envelope; the application prefix is applied.
            expect(sentEnvelope(send)).toMatchObject({
              type: "com.efkit.messaging.created",
              data: { id: 1 },
            });
          });
        }
      }
      await Effect.runPromise(createApplication(Root));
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
            // The codec serializes the envelope; its `data` is the publication.
            codec: {
              encode: (event: { data: { name: string } }) => `name=${event.data.name}`,
              decode: () => ({}),
            },
          });
          yield* adapter.client.publish({
            destination: "orders",
            type: "greeted",
            data: { name: "Ada" },
          });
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
          const adapter = yield* KafkaClientAdapter.make(kafka);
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
    expect(send).toHaveBeenCalledWith({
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
    expect(sentEnvelope(send).data).toEqual(new Uint8Array([0, 255]));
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
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow();
    expect(produce).not.toHaveBeenCalled();
    // @ts-expect-error Not a Kafka instance or token.
    expect(() => kafkaClient({ connection: {} })).toThrow(TypeError);
  });

  it("runs outbound middleware on the client lifecycle before the envelope is encoded", async () => {
    const { kafka, send } = driver();
    @Middleware()
    class Stamp {
      @OnStage(ClientLifecycle, "auth")
      auth(context: ClientCallContext<MessagingPublication>) {
        context.request = { ...context.request, headers: { authorization: "Bearer t" } };
      }

      @OnStage(ClientLifecycle, "envelope")
      envelope(context: ClientCallContext<MessagingPublication>) {
        context.request = { ...context.request, correlationid: "corr-1" };
      }
    }
    @Module()
    @UseClient({
      token: Client,
      adapter: kafkaClient({ connection: kafka }),
      middleware: [Stamp],
    })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module
          .get(Client)
          .publish({ destination: "orders", type: "created", data: { id: 1 } });
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(send).toHaveBeenCalledWith({
      topic: "orders",
      messages: [{ value: expect.any(String), headers: { authorization: "Bearer t" } }],
    });
    expect(sentEnvelope(send)).toMatchObject({ correlationid: "corr-1", data: { id: 1 } });
  });
});
