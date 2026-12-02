import type { Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import type { LoggerAdapter, LoggerAdapterDefinition } from "@effex/logger";
import type { ConsolaInstance } from "consola";
import { createToken } from "@effex/core/extension";
import { makeConsolaLogger } from "./consola-logger.js";

export interface ConsolaAdapterOptions {
  readonly logger: ConsolaInstance;
}

export function consolaAdapter<const Deps extends readonly Token[] = []>(
  options: LazyOptions<ConsolaAdapterOptions, Deps>,
  token: Token<LoggerAdapter> = createToken<LoggerAdapter>("logger/consola"),
): LoggerAdapterDefinition {
  return {
    token,
    provider:
      "useFactory" in options
        ? {
            token,
            ...(options.inject ? { inject: options.inject } : {}),
            useFactory: (...dependencies: never[]) =>
              makeConsolaLogger(Reflect.apply(options.useFactory, undefined, dependencies).logger),
          }
        : { token, useFactory: () => makeConsolaLogger(options.logger) },
  };
}
