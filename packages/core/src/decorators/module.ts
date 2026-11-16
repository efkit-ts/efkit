import { coreMetadata } from "../metadata/metadata-keys.js";
import { SetMetadata } from "./set-metadata.js";
import type { ModuleClass, ModuleOptionsDefinition } from "../types/core.js";

export function Module(options: ModuleOptionsDefinition = {}): (target: ModuleClass) => void {
  for (const key of Object.keys(options))
    if (key !== "deps" && key !== "scope") throw new TypeError(`Unknown module option: ${key}`);
  if (options.scope !== undefined && options.scope !== "global")
    throw new TypeError("Module scope must be global or omitted");
  const deps = options.deps;
  return SetMetadata(coreMetadata.module, {
    ...(deps ? { deps: typeof deps === "function" ? deps : Object.freeze([...deps]) } : {}),
    ...(options.scope ? { scope: options.scope } : {}),
  });
}
