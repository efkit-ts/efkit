import type { ModuleClass, Token } from "./core.js";

/** Reads a committed provider value for `token` as `owners` see it. */
export type ReadDependency = (
  token: Token,
  owners: ReadonlySet<ModuleClass> | undefined,
) => unknown;
