import { UseModule } from "@efkit/core";
import type { UseApiDocumentOptions } from "../types/api-document.js";
import { ApiDocumentModule } from "../api-document.module.js";

export function UseApiDocument(options: UseApiDocumentOptions) {
  return UseModule(ApiDocumentModule.configure(options));
}
