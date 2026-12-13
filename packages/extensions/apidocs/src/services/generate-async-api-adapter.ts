import { generateAsyncApi } from "@efkit/schema/generators/documents";
import type { ApiAdapter, ApiDoc, ApiSpec } from "../types/api-document.js";
import { mergeSpecs } from "../lib/merge-specs.js";

export class GenerateAsyncApiAdapter implements ApiAdapter {
  generate(docs: ApiDoc, baseSpecs?: ApiSpec) {
    return mergeSpecs("asyncapi", generateAsyncApi(docs.title, docs.messaging), baseSpecs);
  }
}
