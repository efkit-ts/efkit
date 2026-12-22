import { CloudEventCodec } from "@efkit/events";
import { Effect } from "effect";
import { Kafka, Partitioners } from "kafkajs";
import { Buffer } from "node:buffer";
import { expect, it, vi } from "vitest";
import { KafkaClientAdapter } from "../src/services/kafka-client-adapter.js";

it("preserves binary payloads, keys and repeated headers as the Buffers kafkajs writes", async () => {
  const kafka = new Kafka({ brokers: ["localhost:9092"] });
  const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
  vi.spyOn(producer, "connect").mockResolvedValue();
  vi.spyOn(producer, "disconnect").mockResolvedValue();
  const send = vi.spyOn(producer, "send").mockResolvedValue([]);
  vi.spyOn(kafka, "producer").mockReturnValue(producer);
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
  const [{ messages }] = send.mock.calls[0]!;
  const [message] = messages;
  expect(Buffer.isBuffer(message!.key)).toBe(true);
  expect(Buffer.isBuffer((message!.headers!.values as unknown[])[1])).toBe(true);
  // Bytes travel as `data_base64` and decode back to the original bytes.
  expect(CloudEventCodec.decode(message!.value as string).data).toEqual(new Uint8Array([0, 255]));
});
