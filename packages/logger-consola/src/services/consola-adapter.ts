import type { Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import type { LoggerAdapter, LoggerAdapterDefinition } from "@efkit/logger";
import type { ConsolaInstance } from "consola";
import { createToken } from "@efkit/core/extension";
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
