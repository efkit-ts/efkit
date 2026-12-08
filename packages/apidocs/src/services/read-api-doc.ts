import type { Class, ModuleGraph } from "@efkit/core/contracts";
import { readMessageDeclarations } from "@efkit/schema-cli/asyncapi";
import { readHttpDeclarations } from "@efkit/schema-cli/openapi";
import type { ApiDoc } from "../types/api-document.js";

export function readApiDoc(graph: ModuleGraph, exclude: (handler: Class) => boolean): ApiDoc {
  return Object.freeze({
    title: graph.root.name,
    http: readHttpDeclarations(graph, undefined, exclude),
    messaging: readMessageDeclarations(graph),
  });
}
