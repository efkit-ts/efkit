import type { Class, MetadataReader } from "@effex/core/contracts";
import { schemaMetadata } from "@effex/schema";
import { Schema } from "effect";

export function graphqlResponseSchema(metadata: MetadataReader, handler: Class) {
  const response = metadata
    .get(schemaMetadata.responses, handler)
    ?.find((item) => item.status === undefined);
  if (response === undefined) {
    return undefined;
  }
  if (!Schema.isSchema(response.model)) {
    throw new TypeError(`${handler.name} GraphQL response must be an Effect schema`);
  }
  return response.model;
}
