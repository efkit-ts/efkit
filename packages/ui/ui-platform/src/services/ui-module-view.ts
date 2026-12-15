import type { ModuleClass } from "@efkit/core/contracts";
import { DIContainer } from "@efkit/core/contracts";
import { methodDependency } from "@efkit/core/extension";

const view = Symbol("efkit/ui/container");

/**
 * Declares a module's own container view. Efkit binds it when it constructs the module, so what
 * the module's `load()` reads goes through the module's own visibility.
 */
export function uiModuleView(target: ModuleClass): (module: object) => DIContainer {
  const read = function (this: object): DIContainer {
    throw new Error(`${target.name} is not constructed by Efkit`);
  };
  Object.defineProperty(target.prototype, view, { value: read });
  return methodDependency(read, DIContainer);
}
