import type { Class, ModuleGraph } from "@efkit/core/contracts";
import { readHttpDeclarations, readMessageDeclarations } from "@efkit/schema/generators/documents";
import type { ApiDoc } from "../types/api-document.js";

export function readApiDoc(graph: ModuleGraph, exclude: (handler: Class) => boolean): ApiDoc {
  return Object.freeze({
    title: graph.root.name,
    http: readHttpDeclarations(graph, undefined, exclude),
    messaging: readMessageDeclarations(graph),
  });
}
