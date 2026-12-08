import type { ModuleClass, ModuleGraph } from "@efkit/core/contracts";
import type { HttpRouter } from "effect/http";
import { ModuleInfo } from "@efkit/core";
import { Get } from "@efkit/http";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import type { UseApiDocumentOptions } from "../types/api-document.js";
import type { DocumentAdapter } from "../types/document-adapter.js";
import { Operation } from "../decorators/operation.js";

const documents = new WeakMap<
  ModuleGraph,
  WeakMap<DocumentAdapter, Map<ModuleClass | undefined, string | Promise<string>>>
>();

export function apiDocumentHandler(options: UseApiDocumentOptions) {
  const { module, adapter } = options;
  const path = options.path ?? adapter.path ?? "/api-document.json";
  if (!path.startsWith("/") || /[?#\s]/.test(path)) {
    throw new TypeError("Document route must be an absolute path without a query or fragment");
  }

  class ApiDocumentHandler {
    constructor(private readonly info: ModuleInfo) {}

    handle() {
      const { graph } = this.info;
      if (module && !graph.modules.includes(module)) {
        throw new Error(`Unknown module "${module.name}" in application`);
      }
      let adapters = documents.get(graph);
      if (!adapters) {
        adapters = new WeakMap();
        documents.set(graph, adapters);
      }
      let cached = adapters.get(adapter);
      if (!cached) {
        cached = new Map();
        adapters.set(adapter, cached);
      }
      let document = cached.get(module);
      if (document === undefined) {
        const entries = cached;
        document = Promise.resolve()
          .then(() => adapter.generate(graph, module))
          .then((value) => {
            const serialized = JSON.stringify(value, null, 2);
            if (serialized === undefined) {
              throw new TypeError("Document adapter did not produce JSON");
            }
            entries.set(module, serialized);
            return serialized;
          })
          .catch((error: unknown) => {
            entries.delete(module);
            throw error;
          });
        cached.set(module, document);
      }
      if (typeof document === "string") {
        return HttpServerResponse.text(document, { contentType: "application/json" });
      }
      const pending = document;
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      return Effect.tryPromise({ try: () => pending, catch: (error) => error }).pipe(
        Effect.map((value) => HttpServerResponse.text(value, { contentType: "application/json" })),
      );
    }
  }
  Get(path as HttpRouter.PathInput)(ApiDocumentHandler);
  Operation({ operationId: `document:${path}` })(ApiDocumentHandler);
  return ApiDocumentHandler;
}
