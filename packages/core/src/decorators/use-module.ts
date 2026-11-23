import type { ModuleClass, ModuleOptions, ModuleVisibility } from "../types/core.js";
import { isConfigurable } from "../composition/is-configurable.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { metadata } from "../metadata/metadata.js";

export function UseModule<M extends ModuleClass>(
  module: M,
  ...entries: [...ModuleOptions<M>, visibility?: ModuleVisibility]
) {
  const hasConfiguration = isConfigurable(module) || module.moduleOptions !== undefined;
  const options = hasConfiguration ? entries[0] : undefined;
  const visibility = (hasConfiguration ? entries[1] : entries[0]) as ModuleVisibility | undefined;
  if (
    visibility &&
    (Object.keys(visibility).some((key) => key !== "global" && key !== "shared") ||
      (visibility.global !== undefined && typeof visibility.global !== "boolean") ||
      (visibility.shared !== undefined && typeof visibility.shared !== "boolean") ||
      (visibility.global && visibility.shared))
  ) {
    throw new TypeError("Invalid module visibility");
  }
  return (target: ModuleClass): void => {
    if (!metadata.has(coreMetadata.module, module)) {
      throw new TypeError(`${module.name} must be marked with @Module() before @UseModule`);
    }
    metadata.add(
      coreMetadata.imports,
      target,
      {
        module,
        options,
        ...(visibility ? { visibility } : {}),
      },
      true,
    );
  };
}
