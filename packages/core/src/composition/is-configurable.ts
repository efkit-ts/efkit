import type { ConfigurableModule, ModuleClass } from "../types/core.js";

export function isConfigurable(module: ModuleClass): module is ModuleClass & ConfigurableModule {
  return "configure" in module && typeof module.configure === "function";
}
