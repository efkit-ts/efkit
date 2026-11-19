import { createToken } from "@effex/utils";
import type { TypedToken } from "@effex/utils";
import type {
  InjectionDefinition,
  ModuleOptionsDefinition,
  ModuleRegistration,
  Token,
} from "../types/core.js";

const injection: TypedToken<InjectionDefinition> = Symbol.for("effex:constructor");

export const coreMetadata = {
  module: createToken<ModuleOptionsDefinition>("core:module"),
  imports: createToken<readonly ModuleRegistration[]>("core:imports"),
  injection,
  methodDependencies: createToken<
    readonly {
      readonly token: Token;
      bind(receiver: object, value: unknown): void;
    }[]
  >("core:method-dependencies"),
};
