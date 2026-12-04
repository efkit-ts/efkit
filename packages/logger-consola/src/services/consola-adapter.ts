import type { Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import type { LoggerAdapter, LoggerAdapterDefinition } from "@efkit/logger";
import type { ConsolaInstance } from "consola";
import { serviceKey } from "@efkit/core";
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
            *use() {
              const dependencies: unknown[] = [];
              for (const dependency of options.inject ?? []) {
                dependencies.push(yield* serviceKey(dependency));
              }
              return makeConsolaLogger(
                Reflect.apply(options.useFactory, undefined, dependencies).logger,
              );
            },
          }
        : {
            token,
            *use() {
              return makeConsolaLogger(options.logger);
            },
          },
  };
}
