import type { ModuleClass, ModuleGraph } from "@efkit/core/contracts";
import type { DocumentAdapter } from "@efkit/schema";
import type { HttpRouter } from "effect/http";
import { Module, ModuleInfo, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { HttpServerResponse } from "effect/http";

export interface UseOpenApiOptions {
  readonly path?: string;
  readonly module?: ModuleClass;
  readonly adapter: DocumentAdapter;
}

const documents = new WeakMap<
  ModuleGraph,
  WeakMap<DocumentAdapter, Map<ModuleClass | undefined, string>>
>();

export function UseOpenApi(options: UseOpenApiOptions) {
  const { path = "/openapi.json", module, adapter } = options;
  if (!path.startsWith("/") || /[?#\s]/.test(path)) {
    throw new TypeError("OpenAPI route must be an absolute path without a query or fragment");
  }

  class OpenApiHandler {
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
        document = JSON.stringify(adapter.generate(graph, module), null, 2);
        if (document === undefined) {
          throw new TypeError("Document adapter did not produce JSON");
        }
        cached.set(module, document);
      }
      return HttpServerResponse.text(document, { contentType: "application/json" });
    }
  }
  Get(path as HttpRouter.PathInput)(OpenApiHandler);

  @Module()
  @UseLayer({
    token: OpenApiHandler,
    *use() {
      return new OpenApiHandler(yield* serviceKey(ModuleInfo));
    },
  })
  @UseHttp({ handlers: [OpenApiHandler] })
  class OpenApiFeature {}

  return UseModule(OpenApiFeature);
}
