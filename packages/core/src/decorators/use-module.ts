import { Context } from "effect";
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
      typeof input.factory !== "function" ||
      (input.inject !== undefined &&
        (!Array.isArray(input.inject) ||
          input.inject.some(
            (token) =>
              typeof token !== "function" && typeof token !== "symbol" && !Context.isKey(token),
          ))))
  ) {
    throw new TypeError("Configured module requires a class, factory and valid inject tokens");
  }
  const module = configured ? input.module : input;
  const options = configured
    ? Object.freeze({
        [CONFIGURED_MODULE]: true as const,
        module,
        factory: input.factory,
        inject: Object.freeze([...(input.inject ?? [])]),
      })
    : undefined;
  if (
    visibility !== undefined &&
    (visibility === null ||
      typeof visibility !== "object" ||
      Array.isArray(visibility) ||
      Reflect.ownKeys(visibility).some((key) => key !== "global" && key !== "shared") ||
      (visibility.global !== undefined && typeof visibility.global !== "boolean") ||
      (visibility.shared !== undefined && typeof visibility.shared !== "boolean") ||
      (visibility.global && visibility.shared))
  ) {
    throw new TypeError("Invalid module visibility");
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
