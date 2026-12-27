import type * as JsonSchema from "effect/JsonSchema";
import type * as Schema from "effect/Schema";
import * as SchemaRepresentation from "effect/SchemaRepresentation";

/** Compile shared/recursive definitions once for multiple declaration roots. */
export function toJsonSchemas(
  schemas: readonly [Schema.Constraint, ...Schema.Constraint[]],
): JsonSchema.MultiDocument<"draft-2020-12"> {
  const [first, ...rest] = schemas;
  return SchemaRepresentation.toJsonSchemaMultiDocument(
    SchemaRepresentation.toRepresentations([first.ast, ...rest.map((schema) => schema.ast)]),
  );
}
