import type { SchemaGenerator } from "../types/generator.js";
import { generateAsyncApi } from "../services/generate-async-api.js";
import { readMessageDeclarations } from "../services/read-message-declarations.js";

export const asyncApiGenerator: SchemaGenerator = {
  type: "asyncapi",
  generate(graph, selected) {
    const document = generateAsyncApi(graph.root.name, readMessageDeclarations(graph, selected));
    return document === undefined ? [] : [{ kind: "document", path: "asyncapi", document }];
  },
};
