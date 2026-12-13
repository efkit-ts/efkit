import type { Schema } from "effect";
import type { OptionalField } from "../types/command.js";

export function Optional<S extends Schema.ConstraintDecoder<unknown>>(schema: S): OptionalField<S> {
  return Object.freeze({ kind: "optional", schema });
}
