import { createToken } from "@effex/utils";
import type {
  InjectionDefinition,
  ModuleOptionsDefinition,
  ModuleRegistration,
} from "../types/core.js";

export const coreMetadata = {
  module: createToken<ModuleOptionsDefinition>("core:module"),
  imports: createToken<readonly ModuleRegistration[]>("core:imports"),
  injection: createToken<InjectionDefinition>("core:injection"),
};
