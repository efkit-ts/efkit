import type { ModuleOptionsDeclaration } from "../types/core.js";

export function moduleOptions<Options>(): ModuleOptionsDeclaration<Options> {
  return Object.freeze({});
}
