import type { ModuleClass } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import { createModuleCoordinator, snapshotConfig } from "@efkit/core/runtime";
import type { ApplicationOptions } from "../types/application.js";
import { ApplicationRuntime } from "../services/application-runtime.js";

/** Options of the earlier bootstrap shape; each now has one place in the application settings. */
const replaced = new Set(["config", "module", "cli", "configSchema", "validator"]);

/** Snapshots direct settings once, before any execution; omitted settings inherit the ambient snapshot. */
export function prepareApplication(
  root: ModuleClass,
  options?: ApplicationOptions,
): () => ApplicationRuntime {
  if (options) {
    if ("modules" in options) {
      throw new TypeError("Declare module imports with @UseModule(), not application options");
    }
    for (const key of Object.keys(options)) {
      if (replaced.has(key)) {
        throw new TypeError(`Unknown application option: ${key}`);
      }
    }
  }
  const declarations = metadata.snapshot();
  const settings = options && snapshotConfig(options);
  return () => new ApplicationRuntime(root, settings, declarations, createModuleCoordinator());
}
