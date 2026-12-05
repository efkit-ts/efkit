import type { ModuleOptionsDefinition } from "../types/core.js";

/** The canonical identity of a module that declares settings: `@<namespace>/<name>`. */
export function moduleIdentity(options: ModuleOptionsDefinition | undefined): string | undefined {
  return options?.namespace === undefined ? undefined : `@${options.namespace}/${options.name}`;
}
