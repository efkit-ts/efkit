import { asyncApiGenerator } from "@efkit/schema-cli/asyncapi";
import type { ApiSpec } from "../types/api-doc.js";
import { useGeneratedApi } from "./use-generated-api.js";

export function UseAsyncApi(path: string, baseSpecs?: ApiSpec) {
  return useGeneratedApi(asyncApiGenerator, path, baseSpecs);
}
