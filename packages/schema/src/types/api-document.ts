import type { ModuleClass } from "@efkit/core/contracts";
import type { UseHttpOptions } from "@efkit/http";
import type { DocumentAdapter } from "./document-adapter.js";

export interface UseApiDocumentOptions extends Pick<
  UseHttpOptions,
  "middleware" | "errorHandlers"
> {
  readonly path?: string;
  readonly module?: ModuleClass;
  readonly adapter: DocumentAdapter;
}
