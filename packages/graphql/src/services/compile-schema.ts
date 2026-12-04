import type { MetadataReader } from "@efkit/core/contracts";
import type { RpcRegistration } from "@efkit/rpc";
import type { DocumentNode, FieldDefinitionNode } from "graphql";
import { schemaMetadata } from "@efkit/schema";
import { Schema } from "effect";
import { buildASTSchema, Kind, validateSchema } from "graphql";
import { graphqlFields } from "./graphql-fields.js";
import { graphqlResponseSchema } from "./response-schema.js";
import { GraphqlSchemaTypes } from "./schema-types.js";

/** Compiles registered Effect schemas into a validated GraphQL document. */
export function compileGraphqlSchema(
  registrations: readonly RpcRegistration[],
  metadata: MetadataReader,
): DocumentNode {
  const types = new GraphqlSchemaTypes();
  const query: FieldDefinitionNode[] = [];
  const mutation: FieldDefinitionNode[] = [];
  for (const field of graphqlFields(registrations, metadata)) {
    const output = graphqlResponseSchema(metadata, field.handler);
    if (!output) {
      throw new TypeError(`${field.handler.name} must declare a GraphQL response schema`);
    }
    const payload = metadata.get(schemaMetadata.payload, field.handler);
    if (payload !== undefined && !Schema.isSchema(payload)) {
      throw new TypeError(`${field.handler.name} must declare an Effect payload schema`);
    }
    const type = types.type(Schema.toRepresentation(output), `${field.name}Result`, false);
    const argument = payload
      ? [
          {
            kind: Kind.INPUT_VALUE_DEFINITION as const,
            name: { kind: Kind.NAME as const, value: "input" },
            type: types.type(Schema.toRepresentation(payload), field.name, true),
          },
        ]
      : [];
    (field.kind === "query" ? query : mutation).push({
      kind: Kind.FIELD_DEFINITION,
      name: { kind: Kind.NAME, value: field.name },
      arguments: argument,
      type,
    });
  }
  if (!query.length) {
    throw new TypeError("GraphQL schema requires at least one query");
  }
  const document: DocumentNode = {
    kind: Kind.DOCUMENT,
    definitions: [
      {
        kind: Kind.OBJECT_TYPE_DEFINITION,
        name: { kind: Kind.NAME, value: "Query" },
        fields: query,
      },
      ...(mutation.length
        ? [
            {
              kind: Kind.OBJECT_TYPE_DEFINITION as const,
              name: { kind: Kind.NAME as const, value: "Mutation" },
              fields: mutation,
            },
          ]
        : []),
      ...types.definitions(),
    ],
  };
  const errors = validateSchema(buildASTSchema(document));
  if (errors.length) {
    throw new TypeError(
      `Invalid GraphQL schema: ${errors.map((error) => error.message).join("; ")}`,
    );
  }
  return document;
}
