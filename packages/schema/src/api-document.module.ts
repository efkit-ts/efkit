import { Module, ModuleInfo, serviceKey, UseLayer } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import type { UseApiDocumentOptions } from "./types/api-document.js";
import { apiDocumentHandler } from "./services/api-document-handler.js";

@Module()
export class ApiDocumentModule {
  static configure(options: UseApiDocumentOptions) {
    const handler = apiDocumentHandler(options);
    class ConfiguredApiDocumentModule extends ApiDocumentModule {}
    Module()(ConfiguredApiDocumentModule);
    UseLayer({
      token: handler,
      *use() {
        return new handler(yield* serviceKey(ModuleInfo));
      },
    })(ConfiguredApiDocumentModule);
    UseHttp({
      handlers: [handler],
      ...(options.middleware && { middleware: options.middleware }),
      ...(options.errorHandlers && { errorHandlers: options.errorHandlers }),
    })(ConfiguredApiDocumentModule);
    return { module: ConfiguredApiDocumentModule, options: {} };
  }
}
