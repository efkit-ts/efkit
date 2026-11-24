import type { ModuleClass } from "../../src/contracts.js";
import { metadata } from "../../src/extension.js";
import { MetadataRegistry, createModuleRuntime } from "../../src/index.js";
import { snapshotConfig } from "../../src/runtime.js";

/**
 * The compose→open pipeline `ApplicationRuntime` runs during startup, driven
 * explicitly so the DI session and its services are testable without booting
 * an application: the same coordinator, composer, default providers and
 * resource opening, just called directly.
 */
export async function openRuntime(root: ModuleClass, config?: Readonly<Record<string, unknown>>) {
  const registry = metadata.fork();
  const runtime = createModuleRuntime();
  const definition = runtime.composer.compose(
    root,
    registry.snapshot(),
    [],
    [{ token: MetadataRegistry, useValue: registry }],
  );
  return await runtime.resources.open({
    ...definition,
    ...(config ? { applicationConfig: snapshotConfig(config) } : {}),
  });
}
