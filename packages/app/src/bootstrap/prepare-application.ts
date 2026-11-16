import { ApplicationRuntime } from "../services/application-runtime.js";
import { createModuleRuntime } from "@effex/core/runtime";
import { metadata } from "@effex/core/extension";
import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import type { ApplicationOptions } from "../types/application.js";
import { snapshotConfig } from "@effex/core/runtime";

export function prepareApplication<M extends ModuleClass>(
  root: M,
  options: ApplicationOptions<ModuleConfiguration<M>> = {},
): () => ApplicationRuntime {
  for (const key of Object.keys(options)) {
    if (key === "modules")
      throw new TypeError("Declare module imports with @UseModule(), not application options");
    if (key !== "config" && key !== "module")
      throw new TypeError(`Unknown application option: ${key}`);
  }
  if (Object.hasOwn(options, "module") && typeof root.configure !== "function")
    throw new TypeError(`${root.name} does not accept module configuration`);
  const registry = metadata.fork();
  const snapshot = {
    ...options,
    ...(options.config ? { config: snapshotConfig(options.config) } : {}),
  };
  return () => new ApplicationRuntime(root, snapshot, registry.fork(), createModuleRuntime());
}
