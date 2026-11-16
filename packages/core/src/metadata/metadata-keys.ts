import { createToken } from "@effex/utils";
import type { TypedToken } from "@effex/utils";
import type {
  InjectionDefinition,
  ModuleOptionsDefinition,
  ModuleRegistration,
} from "../types/core.js";

const injection: TypedToken<InjectionDefinition> = Symbol.for("effex:constructor");

export const coreMetadata = {
  module: createToken<ModuleOptionsDefinition>("core:module"),
  imports: createToken<readonly ModuleRegistration[]>("core:imports"),
  injection,
};
