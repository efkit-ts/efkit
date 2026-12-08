import type { ModuleClass, ModuleGraph } from "@efkit/core/contracts";
import type { UseHttpOptions } from "@efkit/http";
import type { DocumentAdapter } from "@efkit/schema";
import type { HttpRouter } from "effect/http";
import { ModuleInfo, serviceKey, UseLayer } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";

export interface UseOpenApiOptions extends Pick<UseHttpOptions, "middleware" | "errorHandlers"> {
  readonly path?: string;
  readonly module?: ModuleClass;
  readonly adapter: DocumentAdapter;
}

const documents = new WeakMap<
  ModuleGraph,
  WeakMap<DocumentAdapter, Map<ModuleClass | undefined, string | Promise<string>>>
>();

export function UseOpenApi(options: UseOpenApiOptions) {
  const { path = "/openapi.json", module, adapter, middleware, errorHandlers } = options;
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
  Get(path as HttpRouter.PathInput)(OpenApiHandler);

  return (target: ModuleClass) => {
    UseLayer({
      token: OpenApiHandler,
      *use() {
        return new OpenApiHandler(yield* serviceKey(ModuleInfo));
      },
    })(target);
    UseHttp({
      handlers: [OpenApiHandler],
      ...(middleware && { middleware }),
      ...(errorHandlers && { errorHandlers }),
    })(target);
  };
}
