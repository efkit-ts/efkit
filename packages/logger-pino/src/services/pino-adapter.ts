import type { LazyOptions } from "@efkit/core";
import type { Token } from "@efkit/core/contracts";
import type { LoggerAdapter, LoggerAdapterDefinition } from "@efkit/logger";
import type { Logger as PinoLogger } from "pino";
import { createToken, lazy } from "@efkit/core/extension";
import { makePinoLogger } from "./pino-logger.js";

export interface PinoAdapterOptions {
  readonly logger: PinoLogger;
}

/** The options, or a generator that reads what it needs. */
export function pinoAdapter(
  options: LazyOptions<PinoAdapterOptions>,
  token: Token<LoggerAdapter> = createToken<LoggerAdapter>("logger/pino"),
): LoggerAdapterDefinition {
  return {
    token,
    provider: {
      token,
      *use() {
        return makePinoLogger((yield* lazy(options)).logger);
      },
    },
  };
}
