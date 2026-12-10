import type { SchemaGenerator } from "./types.js";
import { generateAsyncApi } from "./generate-async-api.js";
import { readMessageDeclarations } from "./read-message-declarations.js";

export const asyncApiGenerator = {
  type: "asyncapi",
  generate(graph, selected) {
    const document = generateAsyncApi(graph.root.name, readMessageDeclarations(graph, selected));
    return document === undefined ? [] : [{ kind: "document", path: "asyncapi", document }];
  },
} satisfies SchemaGenerator;
