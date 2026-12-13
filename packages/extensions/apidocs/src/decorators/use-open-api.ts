import { createToken, UseLayer } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { ApiAdapter, ApiSpec } from "../types/api-document.js";
import { GenerateOpenApiAdapter } from "../services/generate-open-api-adapter.js";
import { UseDocumentsApi } from "./use-documents-api.js";

export function UseOpenApi(path: string, baseSpecs?: ApiSpec) {
  const adapter = createToken<ApiAdapter>("apidocs/openapi");
  return applyDecorators(
    UseLayer({ token: adapter, use: GenerateOpenApiAdapter }),
    UseDocumentsApi({ path, adapter, ...(baseSpecs === undefined ? {} : { baseSpecs }) }),
  );
}
