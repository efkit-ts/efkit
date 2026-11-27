import { LAZY_MODULE_OPTIONS, type LazyModuleOptions } from "./lazy-module-options.js";

export function isLazyModuleOptions(value: unknown): value is LazyModuleOptions {
  return (
    typeof value === "object" &&
    value !== null &&
    LAZY_MODULE_OPTIONS in value &&
    value[LAZY_MODULE_OPTIONS] === true
  );
}
