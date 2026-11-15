import { coreMetadata } from "../metadata/metadata-keys.js";
import { SetMetadata } from "./set-metadata.js";
import type { ModuleClass, ModuleOptionsDefinition } from "../types/core.js";

export function Module(options: ModuleOptionsDefinition): (target: ModuleClass) => void {
  const deps = options.deps;
  return SetMetadata(
    coreMetadata.module,
    deps ? { deps: typeof deps === "function" ? deps : Object.freeze([...deps]) } : {},
  );
}
