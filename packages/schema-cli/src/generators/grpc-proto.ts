import { compilePlan } from "@effex/rpc-grpc";
import type { SchemaGenerator } from "../types/generator.js";
import { rpcRegistrations } from "../services/rpc-registrations.js";

export const grpcProtoGenerator: SchemaGenerator = {
  type: "proto",
  generate(graph, owner) {
    return rpcRegistrations(graph, owner).flatMap(({ definition, registrations }) =>
      definition.protocol === "grpc" && registrations.some(({ handlers }) => handlers.length > 0)
        ? compilePlan(registrations, graph.metadata).protoFiles.map((file) => ({
            kind: "text" as const,
            path: file.name,
            content: file.content,
          }))
        : [],
    );
  },
};
