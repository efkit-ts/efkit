import type { MetadataReader } from "@efkit/core/contracts";
import type { RpcRegistration } from "@efkit/rpc";
import { MapperKind, mapSchema, pruneSchema } from "@graphql-tools/utils";
import { isSchema, print, printSchema, validateSchema } from "graphql";
import type { GraphqlField } from "./graphql-fields.js";
import { compileGraphqlSchema } from "./compile-schema.js";
import { graphqlFields } from "./graphql-fields.js";
import { validateGraphqlSchema } from "./validate-schema.js";

export const graphqlSchemaGenerator = Object.freeze({
  fields: graphqlFields,
  compile(registrations: readonly RpcRegistration[], metadata: MetadataReader) {
    return `${print(compileGraphqlSchema(registrations, metadata))}\n`;
  },
  project(
    schema: unknown,
    fields: readonly GraphqlField[],
    options: {
      readonly allowUnbound: boolean;
      readonly allowSubscriptions: boolean;
      readonly ownerName: string;
      readonly replaceResolvers?: boolean;
    },
  ) {
    if (!isSchema(schema)) {
      throw new TypeError("GraphQL adapter must declare its schema");
    }
    validateGraphqlSchema(schema, fields, options);
    const keys = new Set(fields.map((field) => `${field.kind}:${field.name}`));
    const filtered = pruneSchema(
      mapSchema(schema, {
        [MapperKind.QUERY_ROOT_FIELD]: (_field, name) =>
          keys.has(`query:${name}`) ? undefined : null,
        [MapperKind.MUTATION_ROOT_FIELD]: (_field, name) =>
          keys.has(`mutation:${name}`) ? undefined : null,
        [MapperKind.SUBSCRIPTION_ROOT_FIELD]: (_field, name) =>
          keys.has(`subscription:${name}`) ? undefined : null,
      }),
    );
    const errors = validateSchema(filtered);
    if (errors.length) {
      throw new TypeError(
        `Cannot generate GraphQL schema for ${options.ownerName}: ${errors.map((error) => error.message).join("; ")}`,
      );
    }
    return `${printSchema(filtered)}\n`;
  },
});
