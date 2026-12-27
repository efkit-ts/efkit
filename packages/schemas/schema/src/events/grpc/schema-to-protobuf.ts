import type { GrpcField, GrpcMessage } from "@efkit/rpc-grpc";
import * as Schema from "effect/Schema";

/**
 * Converts an Effect struct schema to a protobuf message declaration usable
 * with `@Payload(Message)` / `@Response(Message)`. Scalars
 * map to proto scalars (numbers to double, since the schema carries no
 * integer evidence), arrays to repeated fields; nested structures are not
 * representable and throw. Optional keys are indistinguishable from
 * required ones in the schema AST and map to required proto fields.
 */
export function schemaToProtobuf(
  model: Schema.Schema<Readonly<Record<string, unknown>>>,
  options: { readonly name: string; readonly doc?: string },
): GrpcMessage {
  const fields: Record<string, GrpcField> = {};
  let number = 0;
  const scalar = (ast: unknown): GrpcField["type"] | undefined => {
    const tag = (ast as { _tag?: string })._tag;
    if (tag === "String") {
      return "string";
    }
    if (tag === "Boolean") {
      return "bool";
    }
    if (tag === "Number") {
      return "double";
    }
    if (tag === "Uint8Array" || tag === "Declaration") {
      return "bytes";
    }
    return undefined;
  };
  const collect = (
    ast: unknown,
    repeated: boolean,
  ): { type: GrpcField["type"] } & { repeated?: true } => {
    const direct = scalar(ast);
    if (direct !== undefined) {
      return repeated ? { type: direct, repeated: true } : { type: direct };
    }
    const tag = (ast as { _tag?: string })._tag;
    if (tag === "TupleType" || tag === "Arrays") {
      const list = ast as { elements?: readonly unknown[]; rest?: readonly unknown[] };
      const element = (list.rest ?? [])[0] ?? (list.elements ?? [])[0];
      if (element !== undefined) {
        return collect((element as { ast?: unknown }).ast ?? element, true);
      }
    }
    throw new TypeError(`schemaToProtobuf: unsupported field kind ${String(tag)}`);
  };
  const properties =
    (model.ast as { propertySignatures?: readonly unknown[] }).propertySignatures ?? [];
  for (const property of properties) {
    const { name, type } = property as { name: string; type: unknown };
    if (typeof name !== "string") {
      throw new TypeError("schemaToProtobuf: fields must have string keys");
    }
    number += 1;
    fields[name] = { number, ...collect(type, false) };
  }
  return { name: options.name, ...(options.doc ? { doc: options.doc } : {}), fields };
}
