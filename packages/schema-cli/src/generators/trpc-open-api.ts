import { documentation } from "@efkit/core";
import { trpcMethods } from "@efkit/rpc-trpc";
import type { SchemaGenerator } from "../types/generator.js";
import { rpcRegistrations } from "../services/rpc-registrations.js";
import { trpcOpenApi } from "../services/trpc-open-api.js";

export const trpcOpenApiGenerator: SchemaGenerator = {
  type: "openapi",
  generate(graph, owner) {
    return rpcRegistrations(graph, owner)
      .filter(
        ({ definition, registrations }) =>
          definition.protocol === "trpc" &&
          registrations.some(({ handlers }) => handlers.length > 0),
      )
      .map(({ definition, registrations }, index) => {
        const basePath = definition.settings?.["basePath"];
        const operations = new Map(
          registrations.flatMap(({ handlers }) =>
            handlers.map(
              (handler) => [handler, graph.metadata.get(documentation.operation, handler)] as const,
            ),
          ),
        );
        return {
          kind: "document" as const,
          path: index === 0 ? "trpc.openapi" : `trpc.${index + 1}.openapi`,
          document: trpcOpenApi(
            trpcMethods(registrations, graph.metadata),
            operations,
            typeof basePath === "string" ? basePath : undefined,
          ),
        };
      });
  },
};
