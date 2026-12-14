import type { MetadataReader } from "@efkit/core/contracts";
import type { RpcRegistration } from "@efkit/rpc";
import type { TrpcMethod } from "./build-trpc-open-api.js";
import type { SchemaGenerator } from "./types.js";
import { trpcOpenApi } from "./build-trpc-open-api.js";
import { rpcOperations } from "./rpc-operations.js";
import { rpcRegistrations } from "./rpc-registrations.js";

interface TrpcGenerator {
  readonly methods: (
    registrations: readonly RpcRegistration[],
    metadata: MetadataReader,
  ) => readonly TrpcMethod[];
}

function trpcGenerator(value: unknown): TrpcGenerator {
  if (
    typeof value !== "object" ||
    value === null ||
    !("methods" in value) ||
    typeof value.methods !== "function"
  ) {
    throw new TypeError("tRPC adapter must provide schema generation");
  }
  return value as TrpcGenerator;
}

export const trpcOpenApiGenerator = {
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
        return {
          kind: "document" as const,
          path: index === 0 ? "trpc.openapi" : `trpc.${index + 1}.openapi`,
          document: trpcOpenApi(
            trpcGenerator(definition.generator).methods(registrations, graph.metadata),
            rpcOperations(graph, registrations),
            typeof basePath === "string" ? basePath : undefined,
          ),
        };
      });
  },
} satisfies SchemaGenerator;
