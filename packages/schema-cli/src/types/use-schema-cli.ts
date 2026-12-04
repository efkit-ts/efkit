import type { ModuleClass } from "@efkit/core/contracts";

export interface UseSchemaCliOptions {
  readonly root: ModuleClass;
  readonly out?: string;
}
