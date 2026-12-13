import type { SchemaGenerator } from "./types.js";
import { generateOpenApi } from "./generate-open-api.js";
import { readHttpDeclarations } from "./read-http-declarations.js";

export const httpOpenApiGenerator = {
  type: "openapi",
  generate(graph, owner) {
    const document = generateOpenApi(graph.root.name, readHttpDeclarations(graph, owner));
    return document === undefined ? [] : [{ kind: "document", path: "http.openapi", document }];
  },
} satisfies SchemaGenerator;
