import type { MetadataReader } from "@efkit/core/contracts";
import type { RpcRegistration } from "@efkit/rpc";
import type { SchemaGenerator } from "./types.js";
import { rpcRegistrations } from "./rpc-registrations.js";

interface ProtoFile {
  readonly name: string;
  readonly content: string;
}

interface GrpcGenerator {
  readonly compile: (
    registrations: readonly RpcRegistration[],
    metadata: MetadataReader,
  ) => { readonly protoFiles: readonly ProtoFile[] };
}

function grpcGenerator(value: unknown): GrpcGenerator {
  if (
    typeof value !== "object" ||
    value === null ||
    !("compile" in value) ||
    typeof value.compile !== "function"
  ) {
    throw new TypeError("gRPC adapter must provide schema generation");
  }
  return value as GrpcGenerator;
}

export const grpcProtoGenerator = {
  type: "proto",
  generate(graph, owner) {
    return rpcRegistrations(graph, owner).flatMap(({ definition, registrations }) =>
      definition.protocol === "grpc" && registrations.some(({ handlers }) => handlers.length > 0)
        ? grpcGenerator(definition.generator)
            .compile(registrations, graph.metadata)
            .protoFiles.map((file) => ({
              kind: "text" as const,
              path: file.name,
              content: file.content,
            }))
        : [],
    );
  },
} satisfies SchemaGenerator;
