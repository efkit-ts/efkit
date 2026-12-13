import { Option, Predicate, Schema } from "effect";
import { Flag } from "effect/cli";
import type { CommandFlags } from "../types/binding.js";
import type { CommandFields } from "../types/command.js";
import { isCommandName } from "./name.js";

function isField(field: unknown): field is Schema.ConstraintDecoder<unknown> {
  return Schema.isSchema(field);
}

interface PayloadPlan {
  readonly flags: CommandFlags;
  readonly schema: Schema.ConstraintDecoder<unknown>;
  readonly normalize: (value: unknown) => unknown;
}

function optionalField(
  field: unknown,
): field is { readonly kind: "optional"; readonly schema: Schema.ConstraintDecoder<unknown> } {
  return Predicate.isObject(field) && field.kind === "optional" && Schema.isSchema(field.schema);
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
    const plan = optionalField(field)
      ? {
          flags: Flag.optional(Flag.String(name)),
          schema: Schema.optionalKey(Schema.toCodecStringTree(field.schema)),
          normalize: (value: unknown) =>
            Option.isOption(value) ? Option.getOrUndefined(value) : value,
        }
      : Predicate.isObject(field) && field.kind === "switch"
        ? {
            flags: Flag.Boolean(name).pipe(Flag.withDefault(false)),
            schema: Schema.Boolean,
            normalize: (value: unknown) => value,
          }
        : isField(field)
          ? {
              flags: Flag.String(name),
              schema: Schema.toCodecStringTree(field),
              normalize: (value: unknown) => value,
            }
          : group(field, `${name}.`, visited);
    return [key, plan] as const;
  });
  visited.delete(fields);
  return {
    flags: Object.freeze(Object.fromEntries(entries.map(([key, plan]) => [key, plan.flags]))),
    schema: Schema.Struct(Object.fromEntries(entries.map(([key, plan]) => [key, plan.schema]))),
    normalize: (value) => {
      if (!Predicate.isObject(value)) {
        return value;
      }
      return Object.fromEntries(
        entries.flatMap(([key, plan]) => {
          const normalized = plan.normalize(value[key]);
          return normalized === undefined ? [] : [[key, normalized]];
        }),
      );
    },
  };
}

export function commandFlags(fields: CommandFields) {
  const { flags, schema, normalize } = group(fields, "", new Set());
  const decode = Schema.decodeUnknownEffect(schema);
  return { flags, decode: (raw: unknown) => decode(normalize(raw)) };
}
