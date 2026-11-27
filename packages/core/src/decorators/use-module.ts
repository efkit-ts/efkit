import type {
  LazyModuleOptionsFactory,
  ModuleClass,
  ModuleConfiguration,
  ModuleOptions,
  ModuleVisibility,
} from "../types/core.js";
import { isConfigurable } from "../composition/is-configurable.js";
import { isLazyModuleOptions } from "../composition/is-lazy-module-options.js";
import { LAZY_MODULE_OPTIONS, type LazyModuleOptions } from "../composition/lazy-module-options.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { metadata } from "../metadata/metadata.js";

function isLazyModuleOptionsShape(value: unknown): value is {
  readonly useFactory: LazyModuleOptions["useFactory"];
  readonly inject?: readonly ModuleClass[];
} {
  if (
    typeof value !== "object" ||
    value === null ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return false;
  }
  return (
    Reflect.ownKeys(value).every((key) => key === "useFactory" || key === "inject") &&
    Object.hasOwn(value, "useFactory") &&
    "useFactory" in value &&
    typeof value.useFactory === "function" &&
    (!("inject" in value) ||
      value.inject === undefined ||
      (Array.isArray(value.inject) &&
        value.inject.every(
          (dependency) =>
            typeof dependency === "function" && metadata.has(coreMetadata.module, dependency),
        )))
  );
}

export function UseModule<M extends ModuleClass, const Deps extends readonly ModuleClass[]>(
  module: M,
  options: { readonly inject: Deps } & LazyModuleOptionsFactory<ModuleConfiguration<M>, Deps>,
  visibility?: ModuleVisibility,
): (target: ModuleClass) => void;
export function UseModule<M extends ModuleClass>(
  module: M,
  ...entries: [...ModuleOptions<M, []>, visibility?: ModuleVisibility]
): (target: ModuleClass) => void;
export function UseModule(
  module: ModuleClass,
  optionsOrVisibility?: unknown,
  visibilityArgument?: ModuleVisibility,
) {
  const hasConfiguration = isConfigurable(module) || module.moduleOptions !== undefined;
  const rawOptions = hasConfiguration ? optionsOrVisibility : undefined;
  const visibility = hasConfiguration
    ? visibilityArgument
    : (optionsOrVisibility as ModuleVisibility | undefined);
  const options =
    !isLazyModuleOptions(rawOptions) && isLazyModuleOptionsShape(rawOptions)
      ? Object.freeze({
          [LAZY_MODULE_OPTIONS]: true as const,
          useFactory: rawOptions.useFactory,
          inject: Object.freeze([...(rawOptions.inject ?? [])]),
        } satisfies LazyModuleOptions)
      : rawOptions;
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
