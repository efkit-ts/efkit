import type { DocumentAdapter } from "../types/document-adapter.js";
import { httpOpenApiGenerator } from "./http-open-api.js";

export const httpOpenApiAdapter: DocumentAdapter = {
  generate(graph, owner) {
    const file = httpOpenApiGenerator.generate(graph, owner)[0];
    if (!file || file.kind !== "document") {
      throw new Error(
        `${owner?.name ?? graph.root.name} declares nothing that can produce openapi`,
      );
    }
    return file.document;
  },
};
