import type { DocumentAdapter } from "@efkit/schema";
import { httpOpenApiGenerator } from "../generators/http-open-api.js";

export const httpOpenApiAdapter: DocumentAdapter = {
  path: "/openapi.json",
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
