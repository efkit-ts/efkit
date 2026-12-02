import type { SchemaGenerator } from "../types/generator.js";
import { asyncApiGenerator } from "../generators/async-api.js";
import { graphqlSdlGenerator } from "../generators/graphql-sdl.js";
import { grpcProtoGenerator } from "../generators/grpc-proto.js";
import { httpOpenApiGenerator } from "../generators/http-open-api.js";
import { trpcOpenApiGenerator } from "../generators/trpc-open-api.js";

export const generators: SchemaGenerator[] = [
  asyncApiGenerator,
  grpcProtoGenerator,
  graphqlSdlGenerator,
  httpOpenApiGenerator,
  trpcOpenApiGenerator,
];
