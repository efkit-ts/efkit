import { Buffer } from "node:buffer";
import { Effect, Predicate } from "effect";
import { InvalidGrpcResponse } from "../errors/invalid-response.js";
import type { Field, Type } from "protobufjs";

function inRange(field: Field, value: unknown): boolean {
  switch (field.type) {
    case "bytes":
      return value instanceof Uint8Array;
    case "int32":
    case "sint32":
    case "sfixed32":
      return typeof value === "number" && value >= -2_147_483_648 && value <= 2_147_483_647;
    case "uint32":
    case "fixed32":
      return typeof value === "number" && value >= 0 && value <= 4_294_967_295;
    default:
      return true;
  }
}

export function encodeResponse(output: Type, value: unknown) {
  return Effect.try({
    try: () => {
      if (!Predicate.isObject(value)) {
        throw new TypeError("gRPC response must be a protobuf message object");
      }
      const problem = output.verify(value);
      if (problem) {
        throw new TypeError(problem);
      }
      for (const field of output.fieldsArray) {
        const entry = value[field.name];
        const valid = field.repeated
          ? Array.isArray(entry) && entry.every((item: unknown) => inRange(field, item))
          : entry != null && inRange(field, entry);
        if (!Object.hasOwn(value, field.name) || !valid) {
          throw new TypeError(`Invalid protobuf response field ${output.name}.${field.name}`);
        }
      }
      return Buffer.from(output.encode(value).finish());
    },
    catch: (cause) => new InvalidGrpcResponse({ cause }),
  });
}
