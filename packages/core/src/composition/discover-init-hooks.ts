import type { ModuleClass } from "../types/core.js";

export function discoverInitHooks(modules: readonly ModuleClass[]) {
  const hooks = new Map<ModuleClass, (...args: never[]) => unknown>();
  for (const module of modules) {
    let prototype: object | null = module.prototype;
    while (prototype && prototype !== Object.prototype) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, "onStartupInit");
      if (descriptor) {
        if (!("value" in descriptor) || typeof descriptor.value !== "function") {
          throw new TypeError(`${module.name}.onStartupInit must be a prototype method`);
        }
        hooks.set(module, descriptor.value);
        break;
      }
      prototype = Object.getPrototypeOf(prototype);
    }
  }
  return hooks;
}
