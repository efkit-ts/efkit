import { compileGraphqlSchema, graphqlFields, validateGraphqlSchema } from "@efkit/graphql";
import { MapperKind, mapSchema, pruneSchema } from "@graphql-tools/utils";
import { isSchema, print, printSchema, validateSchema } from "graphql";
import type { SchemaGenerator } from "../types/generator.js";
import { rpcRegistrations } from "../services/rpc-registrations.js";

export const graphqlSdlGenerator: SchemaGenerator = {
  type: "graphql",
  generate(graph, owner) {
    return rpcRegistrations(graph, owner)
      .filter(
        ({ definition, registrations }) =>
          definition.protocol === "graphql" &&
          ((owner === undefined && definition.settings?.["schema"] !== undefined) ||
            registrations.some(({ handlers }) => handlers.length > 0)),
      )
      .map(({ definition, registrations }, index) => {
        const schema = definition.settings?.["schema"];
        const allowSubscriptions = definition.settings?.["subscriptions"] === "sse";
        const fields = graphqlFields(registrations, graph.metadata);
        if (schema === undefined) {
          if (!allowSubscriptions && fields.some((field) => field.kind === "subscription")) {
            throw new TypeError("GraphQL subscriptions are not supported by this adapter");
          }
          return {
            kind: "text" as const,
            path: index === 0 ? "schema.graphql" : `schema.${index + 1}.graphql`,
            content: `${print(compileGraphqlSchema(registrations, graph.metadata))}\n`,
          };
        }
        if (!isSchema(schema)) {
          throw new TypeError("GraphQL adapter must declare its schema");
        }
        const keys = new Set(fields.map((field) => `${field.kind}:${field.name}`));
        const replaceResolvers = definition.settings?.["replaceResolvers"];
        if (replaceResolvers !== undefined && typeof replaceResolvers !== "boolean") {
          throw new TypeError("GraphQL replaceResolvers must be a boolean");
        }
        validateGraphqlSchema(schema, fields, {
          allowUnbound: owner !== undefined,
          allowSubscriptions,
          replaceResolvers,
        });
        const filtered =
          owner === undefined
            ? schema
            : pruneSchema(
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
            `Cannot generate GraphQL schema for ${owner?.name ?? graph.root.name}: ${errors.map((error) => error.message).join("; ")}`,
          );
        }
        return {
          kind: "text" as const,
          path: index === 0 ? "schema.graphql" : `schema.${index + 1}.graphql`,
          content: `${printSchema(filtered)}\n`,
        };
      });
  },
};
