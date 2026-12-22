import { Effect, Result } from "effect";
import { ProtobufDescriptor } from "effect/protobuf";
import { Buffer } from "node:buffer";
import { expect, it } from "vitest";
import { responseEncoder } from "../src/protobuf/encode-response.js";

const registry = Result.getOrThrow(
  ProtobufDescriptor.make([
    {
      name: "reply.proto",
      syntax: "proto3",
      dependency: [],
      message_type: [
        {
          name: "Reply",
          field: [
            { name: "text", number: 1, label: 1, type: 9 },
            { name: "count", number: 2, label: 1, type: 5 },
          ],
        },
      ],
    },
  ]),
);

it("encodes a response into the Buffer that @grpc/grpc-js writes", async () => {
  const encode = responseEncoder(registry.getMessage("Reply")!);
  const bytes = await Effect.runPromise(encode({ text: "hi", count: 150 }));
  expect(Buffer.isBuffer(bytes)).toBe(true);
  expect([...bytes]).toEqual([0x0a, 0x02, 0x68, 0x69, 0x10, 0x96, 0x01]);
});
