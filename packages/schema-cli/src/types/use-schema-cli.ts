import type { ModuleClass } from "@effex/core/contracts";

export interface UseSchemaCliOptions {
  readonly root: ModuleClass;
  readonly out?: string;
}
