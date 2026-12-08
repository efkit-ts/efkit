import type { GraphQLSchema } from "graphql";
import { isObjectType, validateSchema } from "graphql";
import type { GraphqlField } from "./graphql-fields.js";

export function validateGraphqlSchema(
  schema: GraphQLSchema,
  fields: readonly GraphqlField[],
  options: {
    readonly replaceResolvers?: boolean | undefined;
    readonly allowUnbound?: boolean;
    readonly allowSubscriptions?: boolean;
  } = {},
) {
  if (options.replaceResolvers !== undefined && typeof options.replaceResolvers !== "boolean") {
    throw new TypeError("GraphQL replaceResolvers must be a boolean");
  }
  const subscription = schema.getSubscriptionType();
  if (
    !options.allowSubscriptions &&
    (subscription || fields.some((field) => field.kind === "subscription"))
  ) {
    throw new TypeError("GraphQL subscriptions are not supported by this adapter");
  }
  const errors = validateSchema(schema);
  if (errors.length) {
    throw new TypeError(
      `Invalid GraphQL schema: ${errors.map((error) => error.message).join("; ")}`,
    );
  }
  const roots = {
    query: schema.getQueryType(),
    mutation: schema.getMutationType(),
    subscription,
  };
  if (subscription && (subscription === roots.query || subscription === roots.mutation)) {
    throw new TypeError("GraphQL subscriptions require a distinct root object");
  }
  for (const type of Object.values(schema.getTypeMap())) {
    if (
      !isObjectType(type) ||
      type === roots.query ||
      type === roots.mutation ||
      type === roots.subscription ||
      type.name.startsWith("__")
    ) {
      continue;
    }
    for (const field of Object.values(type.getFields())) {
      if (field.resolve || field.subscribe) {
        throw new TypeError(
          `GraphQL field resolver ${type.name}.${field.name} is not supported; use data fields`,
        );
      }
    }
  }
  const keys = new Set(fields.map((field) => `${field.kind}:${field.name}`));
  for (const field of fields) {
    const root = roots[field.kind];
    if (!root?.getFields()[field.name]) {
      throw new TypeError(`GraphQL ${field.kind} "${field.name}" is not in the schema`);
    }
  }
  for (const [kind, root] of Object.entries(roots)) {
    for (const [name, field] of Object.entries(root?.getFields() ?? {})) {
      if (!keys.has(`${kind}:${name}`)) {
        if (!options.allowUnbound) {
          throw new TypeError(`GraphQL ${kind} "${name}" has no registered handler`);
        }
        continue;
      }
      if (
        (field.resolve || (kind === "subscription" && field.subscribe)) &&
        !options.replaceResolvers
      ) {
        throw new TypeError(
          `GraphQL ${kind} "${name}" has a schema resolver; set replaceResolvers only after moving its authorization and middleware to Efkit`,
        );
      }
    }
  }
}
