import type { TypedToken } from "@effex/utils";
import { createToken } from "@effex/utils";
import type { ModuleOptionsDefinition, ServiceDependencyDefinition, Token } from "../types/core.js";
import type { Declaration } from "../types/declaration.js";

const serviceDependencies: TypedToken<ServiceDependencyDefinition> = Symbol.for(
  "effex:service-dependencies",
);

export const coreMetadata = {
  module: createToken<ModuleOptionsDefinition>("core:module"),
  imports: createToken<readonly Declaration[]>("core:imports"),
  serviceDependencies,
  methodDependencies: createToken<
    readonly {
      readonly token: Token;
      bind(receiver: object, value: unknown): void;
    }[]
  >("core:method-dependencies"),
};
