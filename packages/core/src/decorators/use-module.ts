import type { ConfiguredModule, ModuleClass, ModuleVisibility } from "../types/core.js";
import { CONFIGURED_MODULE } from "../composition/configured-module-brand.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { metadata } from "../metadata/metadata.js";

export function UseModule<M extends ModuleClass>(
  module: ConfiguredModule<M>,
  visibility?: ModuleVisibility,
): (target: ModuleClass) => void;
export function UseModule<M extends ModuleClass>(
  module: M,
  visibility?: ModuleVisibility,
): (target: ModuleClass) => void;
export function UseModule(input: ModuleClass | ConfiguredModule, visibility?: ModuleVisibility) {
  const configured = typeof input !== "function";
  if (
    configured &&
    (input === null ||
      typeof input !== "object" ||
      typeof input.module !== "function" ||
      !("options" in input))
  ) {
    throw new TypeError("Configured module requires a class and options");
  }
  const module = configured ? input.module : input;
  const options = configured
    ? Object.freeze({ [CONFIGURED_MODULE]: true as const, module, options: input.options })
    : undefined;
  if (visibility !== undefined) {
    const record =
      typeof visibility === "object" && visibility !== null && !Array.isArray(visibility);
    const keys = record ? Reflect.ownKeys(visibility) : [];
    if (
      !record ||
      keys.some((key) => key !== "shared") ||
      (visibility.shared !== undefined && typeof visibility.shared !== "boolean")
    ) {
      // Application-wide visibility belongs to the imported module's own declaration.
      throw new TypeError(
        keys.includes("global")
          ? 'Invalid module visibility: @UseModule takes only { shared }; declare @Module({ visibility: "global" }) on the imported module instead'
          : "Invalid module visibility",
      );
    }
  }
  const savedVisibility = visibility === undefined ? undefined : Object.freeze({ ...visibility });
  return (target: ModuleClass): void => {
    if (!metadata.has(coreMetadata.module, module)) {
      throw new TypeError(`${module.name} must be marked with @Module() before @UseModule`);
    }
    metadata.add(
      coreMetadata.imports,
      target,
      {
        kind: "import",
        registration: {
          module,
          options,
          ...(savedVisibility ? { visibility: savedVisibility } : {}),
        },
      },
      true,
    );
  };
}
