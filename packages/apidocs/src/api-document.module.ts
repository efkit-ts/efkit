import type { ConfiguredModule, ModuleContext, ModuleLifecycle } from "@efkit/core/contracts";
import { Module, ModuleInfo, serviceKey } from "@efkit/core";
import { resolveAdapter } from "@efkit/core/extension";
import type { ApiDocumentHandler } from "./services/api-document-handler.js";
import type { UseDocumentsApiOptions } from "./types/api-document.js";

interface ApiDocumentOptions extends Pick<UseDocumentsApiOptions, "adapter" | "baseSpecs"> {
  readonly handler: typeof ApiDocumentHandler;
}

@Module({ rootOnly: true })
export class ApiDocumentModule implements ModuleLifecycle<ApiDocumentOptions> {
  static configure(
    options: ApiDocumentOptions,
  ): ConfiguredModule<typeof ApiDocumentModule, ApiDocumentOptions> {
    return { module: ApiDocumentModule, options };
  }

  onStartupInit(module: ModuleContext<ApiDocumentOptions>) {
    for (const use of module.uses) {
      const adapter = resolveAdapter(module, use);
      const { handler, baseSpecs } = use.options!;
      module.useLayer(
        {
          token: handler,
          *use() {
            const resolved = yield* serviceKey(adapter);
            if (typeof resolved?.generate !== "function") {
              throw new TypeError("API document adapter must provide generate");
            }
            return yield* handler.make(resolved, yield* serviceKey(ModuleInfo), baseSpecs);
          },
        },
        use,
      );
    }
  }
}
