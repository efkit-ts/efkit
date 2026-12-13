import { Schema, SchemaRepresentation } from "effect";
import type { JsonSchemaOptions } from "../types/schema.js";

export function toJsonSchema(schema: Schema.Constraint, options: JsonSchemaOptions = {}) {
  const { side = "encoded", ...settings } = options;
  const source = side === "type" ? Schema.toType(schema) : schema;
  return SchemaRepresentation.toJsonSchemaDocument(
    Schema.toRepresentation(source, settings),
    settings,
  );
}
