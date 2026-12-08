import { createToken, UseLayer } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { ApiAdapter, ApiSpec } from "../types/api-document.js";
import { GenerateAsyncApiAdapter } from "../services/generate-async-api-adapter.js";
import { UseDocumentsApi } from "./use-documents-api.js";

export function UseAsyncApi(path: string, baseSpecs?: ApiSpec) {
  const adapter = createToken<ApiAdapter>("apidocs/asyncapi");
  return applyDecorators(
    UseLayer({ token: adapter, use: GenerateAsyncApiAdapter }),
    UseDocumentsApi({ path, adapter, ...(baseSpecs === undefined ? {} : { baseSpecs }) }),
  );
}
