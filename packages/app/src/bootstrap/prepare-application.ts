import type { ModuleClass, ModuleConfiguration } from "@effex/core/contracts";
import { isConfigurable, metadata } from "@effex/core/extension";
import { createModuleCoordinator, snapshotConfig } from "@effex/core/runtime";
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
    if (key !== "config" && key !== "module") {
      throw new TypeError(`Unknown application option: ${key}`);
    }
  }
  if (
    Object.hasOwn(options, "module") &&
    !isConfigurable(root) &&
    root.moduleOptions === undefined
  ) {
    throw new TypeError(`${root.name} does not accept module configuration`);
  }
  const registry = metadata.fork();
  const snapshot = {
    ...options,
    ...(options.config ? { config: snapshotConfig(options.config) } : {}),
  };
  return () => new ApplicationRuntime(root, snapshot, registry.fork(), createModuleCoordinator());
}
