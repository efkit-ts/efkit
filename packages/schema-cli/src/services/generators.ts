import type { SchemaGenerator } from "../types/generator.js";

// Generators load lazily so each capability package stays an optional peer.
export const generators: (() => Promise<SchemaGenerator>)[] = [
  async () => (await import("../generators/async-api.js")).asyncApiGenerator,
  async () => (await import("../generators/grpc-proto.js")).grpcProtoGenerator,
  async () => (await import("../generators/graphql-sdl.js")).graphqlSdlGenerator,
  async () => (await import("../generators/http-open-api.js")).httpOpenApiGenerator,
  async () => (await import("../generators/trpc-open-api.js")).trpcOpenApiGenerator,
];
