import type { MetadataReader } from "@efkit/core/contracts";
import type { RpcRegistration } from "@efkit/rpc";
import type { SchemaGenerator } from "./types.js";
import { rpcRegistrations } from "./rpc-registrations.js";

interface GraphqlField {
  readonly kind: "query" | "mutation" | "subscription";
  readonly name: string;
}

interface GraphqlGenerator {
  readonly fields: (
    registrations: readonly RpcRegistration[],
    metadata: MetadataReader,
  ) => readonly GraphqlField[];
  readonly compile: (registrations: readonly RpcRegistration[], metadata: MetadataReader) => string;
  readonly project: (
    schema: unknown,
    fields: readonly GraphqlField[],
    options: {
      readonly allowUnbound: boolean;
      readonly allowSubscriptions: boolean;
      readonly ownerName: string;
      readonly replaceResolvers?: boolean;
    },
  ) => string;
}

function graphqlGenerator(value: unknown): GraphqlGenerator {
  if (
    typeof value !== "object" ||
    value === null ||
    !("compile" in value) ||
    typeof value.compile !== "function" ||
    !("fields" in value) ||
    typeof value.fields !== "function" ||
    !("project" in value) ||
    typeof value.project !== "function"
  ) {
    throw new TypeError("GraphQL adapter must provide schema generation");
  }
  return value as GraphqlGenerator;
}

export const graphqlSdlGenerator = {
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
        const generator = graphqlGenerator(definition.generator);
        const fields = generator.fields(registrations, graph.metadata);
        const replaceResolvers = definition.settings?.["replaceResolvers"];
        if (replaceResolvers !== undefined && typeof replaceResolvers !== "boolean") {
          throw new TypeError("GraphQL replaceResolvers must be a boolean");
        }
        if (
          schema === undefined &&
          !allowSubscriptions &&
          fields.some((field) => field.kind === "subscription")
        ) {
          throw new TypeError("GraphQL subscriptions are not supported by this adapter");
        }
        return {
          kind: "text" as const,
          path: index === 0 ? "schema.graphql" : `schema.${index + 1}.graphql`,
          content:
            schema === undefined
              ? generator.compile(registrations, graph.metadata)
              : generator.project(schema, fields, {
                  allowUnbound: owner !== undefined,
                  allowSubscriptions,
                  ownerName: owner?.name ?? graph.root.name,
                  ...(replaceResolvers === undefined ? {} : { replaceResolvers }),
                }),
        };
      });
  },
} satisfies SchemaGenerator;
