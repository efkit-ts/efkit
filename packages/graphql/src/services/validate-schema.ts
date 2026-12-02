import type { GraphQLSchema } from "graphql";
import { isObjectType, validateSchema } from "graphql";
import type { GraphqlField } from "./graphql-fields.js";

export function validateGraphqlSchema(
  schema: GraphQLSchema,
  fields: readonly GraphqlField[],
  options: {
    readonly replaceResolvers?: boolean | undefined;
    readonly allowUnbound?: boolean;
  } = {},
) {
  if (options.replaceResolvers !== undefined && typeof options.replaceResolvers !== "boolean") {
    throw new TypeError("GraphQL replaceResolvers must be a boolean");
  }
  const errors = validateSchema(schema);
  if (errors.length) {
    throw new TypeError(
      `Invalid GraphQL schema: ${errors.map((error) => error.message).join("; ")}`,
    );
  }
  if (schema.getSubscriptionType()) {
    throw new TypeError("GraphQL subscriptions are not supported");
  }
  const query = schema.getQueryType();
  const mutation = schema.getMutationType();
  for (const type of Object.values(schema.getTypeMap())) {
    if (!isObjectType(type) || type === query || type === mutation || type.name.startsWith("__")) {
      continue;
    }
    for (const field of Object.values(type.getFields())) {
      if (field.resolve) {
        throw new TypeError(
          `GraphQL field resolver ${type.name}.${field.name} is not supported; use data fields`,
        );
      }
    }
  }
  const keys = new Set(fields.map((field) => `${field.kind}:${field.name}`));
  for (const field of fields) {
    const root = field.kind === "query" ? query : mutation;
    if (!root?.getFields()[field.name]) {
      throw new TypeError(`GraphQL ${field.kind} "${field.name}" is not in the schema`);
    }
  }
  for (const [kind, root] of [
    ["query", query],
    ["mutation", mutation],
  ] as const) {
    for (const [name, field] of Object.entries(root?.getFields() ?? {})) {
      if (!keys.has(`${kind}:${name}`)) {
        if (!options.allowUnbound) {
          throw new TypeError(`GraphQL ${kind} "${name}" has no registered handler`);
        }
        continue;
      }
      if (field.resolve && !options.replaceResolvers) {
        throw new TypeError(
          `GraphQL ${kind} "${name}" has a schema resolver; set replaceResolvers only after moving its authorization and middleware to Effex`,
        );
      }
    }
  }
}
