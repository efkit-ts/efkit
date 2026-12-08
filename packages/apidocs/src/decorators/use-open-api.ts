import { httpOpenApiGenerator } from "@efkit/schema-cli/openapi";
import type { ApiSpec } from "../types/api-doc.js";
import { useGeneratedApi } from "./use-generated-api.js";

export function UseOpenApi(path: string, baseSpecs?: ApiSpec) {
  return useGeneratedApi(httpOpenApiGenerator, path, baseSpecs);
}
