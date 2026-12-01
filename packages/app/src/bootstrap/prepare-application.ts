import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import { isConfigurable, metadata } from "@effex/core/extension";
import {
  createModuleCoordinator,
  snapshotConfig,
  snapshotModuleOptions,
} from "@effex/core/runtime";
import type { ApplicationOptions } from "../types/application.js";
import { ApplicationRuntime } from "../services/application-runtime.js";

export function prepareApplication<M extends ModuleClass>(
  root: M,
  options: ApplicationOptions<ModuleConfiguration<M>> = {},
): () => ApplicationRuntime {
  for (const key of Object.keys(options)) {
    if (key === "modules") {
      throw new TypeError("Declare module imports with @UseModule(), not application options");
    }
    if (key !== "config" && key !== "module" && key !== "cli") {
      throw new TypeError(`Unknown application option: ${key}`);
    }
  }
  if (Object.hasOwn(options, "module") && !isConfigurable(root)) {
    throw new TypeError(`${root.name} does not accept module configuration`);
  }
  const declarations = metadata.snapshot();
  const snapshot = {
    ...options,
    ...(options.config ? { config: snapshotConfig(options.config) } : {}),
    ...(Object.hasOwn(options, "module") ? { module: snapshotModuleOptions(options.module) } : {}),
  };
  return () => new ApplicationRuntime(root, snapshot, declarations, createModuleCoordinator());
}
