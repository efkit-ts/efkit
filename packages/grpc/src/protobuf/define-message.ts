import { isProtoIdentifier } from "./identifier.js";
import type { GrpcField, GrpcMessage, GrpcScalar } from "../types/message.js";

const scalars = new Set<GrpcScalar>([
  "bool",
  "bytes",
  "double",
  "fixed32",
  "float",
  "int32",
  "sfixed32",
  "sint32",
  "string",
  "uint32",
]);

export function defineMessage<const Fields extends Readonly<Record<string, GrpcField>>>(
  definition: GrpcMessage<Fields>,
): GrpcMessage<Fields> {
  if (
    !isProtoIdentifier(definition.name) ||
    (definition.doc !== undefined && typeof definition.doc !== "string")
  ) {
    throw new TypeError("Invalid protobuf message declaration");
  }
  const numbers = new Set<number>();
  const names = new Set<string>();
  const entries = Object.entries(definition.fields).map(([field, value]) => {
    const jsonName = field.replace(/_([a-z0-9])/gi, (_, char: string) => char.toUpperCase());
    if (
      !isProtoIdentifier(field) ||
      names.has(jsonName) ||
      !scalars.has(value.type) ||
      (value.repeated !== undefined && value.repeated !== true)
    ) {
      throw new TypeError(`Invalid protobuf field ${definition.name}.${field}`);
    }
    const { number } = value;
    if (
      !Number.isInteger(number) ||
      number < 1 ||
      number > 536_870_911 ||
      (number >= 19_000 && number <= 19_999) ||
      numbers.has(number)
    ) {
      throw new TypeError(
        `Invalid or duplicate protobuf field number ${number} in ${definition.name}.${field}`,
      );
    }
    names.add(jsonName);
    numbers.add(number);
    return [field, Object.freeze({ ...value })] as const;
  });
  return Object.freeze({
    ...definition,
    fields: Object.freeze(Object.fromEntries(entries)) as Fields,
  });
}
