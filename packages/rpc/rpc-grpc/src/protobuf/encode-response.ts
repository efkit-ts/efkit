import type { ProtobufDescriptor } from "effect/protobuf";
import { Effect, Predicate, Result } from "effect";
import { ProtobufMessage } from "effect/protobuf";
import { Buffer } from "node:buffer";
import { InvalidGrpcResponse } from "../errors/invalid-response.js";

export function responseEncoder(output: ProtobufDescriptor.MessageDescriptor) {
  const encode = ProtobufMessage.encode(output);
  return (value: unknown) =>
    Effect.try({
      try: () => {
        if (!Predicate.isObject(value)) {
          throw new TypeError("gRPC response must be a protobuf message object");
        }
        // The encoder omits fields that are absent, so every declared field must be present.
        for (const { name } of output.fields) {
          if (!Object.hasOwn(value, name) || value[name] === null || value[name] === undefined) {
            throw new TypeError(`Invalid protobuf response field ${output.name}.${name}`);
          }
        }
        return Buffer.from(Result.getOrThrow(encode(value)));
      },
      catch: (cause) => new InvalidGrpcResponse({ cause }),
    });
}
