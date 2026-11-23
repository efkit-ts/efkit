import type { ModuleClass, ModuleOptionsDefinition } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { SetMetadata } from "./set-metadata.js";

export function Module<M extends ModuleClass = ModuleClass>(
  options: ModuleOptionsDefinition = {},
): (target: M) => void {
  for (const key of Object.keys(options)) {
    if (key !== "deps" && key !== "visibility") {
      throw new TypeError(`Unknown module option: ${key}`);
    }
  }
  if (options.visibility !== undefined && options.visibility !== "global") {
    throw new TypeError("Module visibility must be global or omitted");
  }
  const visibility = options.visibility;
  const deps = options.deps;
  return SetMetadata(coreMetadata.module, {
    ...(deps ? { deps: typeof deps === "function" ? deps : Object.freeze([...deps]) } : {}),
    ...(visibility ? { visibility } : {}),
  });
}
