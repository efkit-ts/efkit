import type { DocumentAdapter } from "@efkit/schema";
import { asyncApiGenerator } from "../generators/async-api.js";

export const asyncApiAdapter: DocumentAdapter = {
  path: "/asyncapi.json",
  generate(graph, owner) {
    const file = asyncApiGenerator.generate(graph, owner)[0];
    if (!file || file.kind !== "document") {
      throw new Error(
        `${owner?.name ?? graph.root.name} declares nothing that can produce asyncapi`,
      );
    }
    return file.document;
  },
};
