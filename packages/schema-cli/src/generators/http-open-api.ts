import type { SchemaGenerator } from "../types/generator.js";
import { generateOpenApi } from "../services/generate-open-api.js";
import { readHttpDeclarations } from "../services/read-http-declarations.js";

export const httpOpenApiGenerator: SchemaGenerator = {
  type: "openapi",
  generate(graph, owner) {
    const document = generateOpenApi(graph.root.name, readHttpDeclarations(graph, owner));
    return document === undefined ? [] : [{ kind: "document", path: "http.openapi", document }];
  },
};
