import { createToken, UseLayer } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import { Predicate } from "effect";
import type { ApiAdapter, ApiDoc, ApiSpec } from "../types/api-doc.js";
import { mergeSpecs } from "../document/merge-specs.js";
import { UseDocumentsApi } from "./use-documents-api.js";

interface Generator {
  readonly type: string;
  generate(
    graph: ApiDoc["graph"],
    owner: ApiDoc["owner"],
  ): readonly (
    | { readonly kind: "document"; readonly document: unknown }
    | { readonly kind: "text" }
  )[];
}

export function useGeneratedApi(generator: Generator, path: string, baseSpecs?: ApiSpec) {
  const token = createToken<ApiAdapter>(`${generator.type}:${path}`);
  return applyDecorators(
    UseLayer(token, {
      generate({ graph, owner }, base) {
        const files = generator.generate(graph, owner);
        if (files.length === 0) {
          if (base !== undefined) {
            return base;
          }
          throw new Error(`${owner.name} declares nothing that can produce ${generator.type}`);
        }
        const file = files[0];
        if (file?.kind !== "document" || !Predicate.isObject(file.document)) {
          throw new TypeError(`${generator.type} generator did not produce a document object`);
        }
        return base === undefined ? file.document : mergeSpecs(base, file.document);
      },
    }),
    UseDocumentsApi({ path, adapter: token, ...(baseSpecs !== undefined && { baseSpecs }) }),
  );
}
