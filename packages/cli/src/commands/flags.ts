import { Predicate, Schema } from "effect";
import { Flag } from "effect/cli";
import { isCommandName } from "./name.js";
import type { CommandFlags } from "../types/binding.js";
import type { CommandFields } from "../types/command.js";

function isField(field: unknown): field is Schema.ConstraintDecoder<unknown> {
  return Schema.isSchema(field);
}

interface PayloadPlan {
  readonly flags: CommandFlags;
  readonly schema: Schema.ConstraintDecoder<unknown>;
}

function group(fields: unknown, prefix: string, visited: Set<object>): PayloadPlan {
  if (!Predicate.isObject(fields) || visited.has(fields)) {
    throw new TypeError("CLI payload must contain non-circular groups of schema fields");
  }
  visited.add(fields);
  const entries = Object.entries(fields).map(([key, field]) => {
    if (!isCommandName(key)) {
      throw new TypeError(`Invalid CLI payload key: ${key}`);
    }
    const name = prefix + key;
    const plan = isField(field)
      ? { flags: Flag.String(name), schema: Schema.toCodecStringTree(field) }
      : group(field, `${name}.`, visited);
    return [key, plan] as const;
  });
  visited.delete(fields);
  return {
    flags: Object.freeze(Object.fromEntries(entries.map(([key, plan]) => [key, plan.flags]))),
    schema: Schema.Struct(Object.fromEntries(entries.map(([key, plan]) => [key, plan.schema]))),
  };
}

export function commandFlags(fields: CommandFields) {
  const { flags, schema } = group(fields, "", new Set());
  return { flags, decode: Schema.decodeUnknownEffect(schema) };
}
