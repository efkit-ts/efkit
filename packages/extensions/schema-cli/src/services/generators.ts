import type { SchemaGenerator } from "@efkit/schema/generators";

// Generators load lazily so each capability package stays an optional peer.
export const generators: (() => Promise<SchemaGenerator>)[] = [
  async () => (await import("@efkit/schema/generators/documents")).asyncApiGenerator,
  async () => (await import("@efkit/schema/generators/rpc")).grpcProtoGenerator,
  async () => (await import("@efkit/schema/generators/rpc")).graphqlSdlGenerator,
  async () => (await import("@efkit/schema/generators/documents")).httpOpenApiGenerator,
  async () => (await import("@efkit/schema/generators/rpc")).trpcOpenApiGenerator,
  async () => (await import("@efkit/schema/generators/rpc")).jsonRpcOpenRpcGenerator,
];
