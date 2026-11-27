import type { ModuleClass } from "../types/core.js";
import type { LazyModuleOptions } from "./lazy-module-options.js";

export function assertLazyModuleOptions(
  value: LazyModuleOptions,
  owner: ModuleClass,
  module: ModuleClass,
): asserts value is LazyModuleOptions & { readonly inject?: readonly ModuleClass[] } {
  if (value.inject === undefined) {
    return;
  }
  if (!Array.isArray(value.inject)) {
    throw new TypeError(
      `${owner.name} lazy options for ${module.name} must provide inject as an array`,
    );
  }
  for (const dependency of value.inject) {
    if (typeof dependency !== "function") {
      throw new TypeError(
        `${owner.name} lazy options for ${module.name} inject must contain module classes`,
      );
    }
  }
}
