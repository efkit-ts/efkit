import { generateOpenApi } from "@efkit/schema/generators/documents";
import type { ApiAdapter, ApiDoc, ApiSpec } from "../types/api-document.js";
import { mergeSpecs } from "../lib/merge-specs.js";

export class GenerateOpenApiAdapter implements ApiAdapter {
  generate(docs: ApiDoc, baseSpecs?: ApiSpec) {
    return mergeSpecs("openapi", generateOpenApi(docs.title, docs.http), baseSpecs);
  }
}
