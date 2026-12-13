import type { LazyOptions } from "@efkit/core";
import type { Token } from "@efkit/core/contracts";
import type { LoggerAdapter, LoggerAdapterDefinition } from "@efkit/logger";
import type { ConsolaInstance } from "consola";
import { createToken, lazy } from "@efkit/core/extension";
import { makeConsolaLogger } from "./consola-logger.js";

export interface ConsolaAdapterOptions {
  readonly logger: ConsolaInstance;
}

/** The options, or a generator that reads what it needs. */
export function consolaAdapter(
  options: LazyOptions<ConsolaAdapterOptions>,
  token: Token<LoggerAdapter> = createToken<LoggerAdapter>("logger/consola"),
): LoggerAdapterDefinition {
  return {
    token,
    provider: {
      token,
      *use() {
        return makeConsolaLogger((yield* lazy(options)).logger);
      },
    },
  };
}
