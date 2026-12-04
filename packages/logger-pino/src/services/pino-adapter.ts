import type { Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import type { LoggerAdapter, LoggerAdapterDefinition } from "@efkit/logger";
import type { Logger as PinoLogger } from "pino";
import { createToken } from "@efkit/core/extension";
import { makePinoLogger } from "./pino-logger.js";

export interface PinoAdapterOptions {
  readonly logger: PinoLogger;
}

export function pinoAdapter<const Deps extends readonly Token[] = []>(
  options: LazyOptions<PinoAdapterOptions, Deps>,
  token: Token<LoggerAdapter> = createToken<LoggerAdapter>("logger/pino"),
): LoggerAdapterDefinition {
  return {
    token,
    provider:
      "useFactory" in options
        ? {
            token,
            ...(options.inject ? { inject: options.inject } : {}),
            useFactory: (...dependencies: never[]) =>
              makePinoLogger(Reflect.apply(options.useFactory, undefined, dependencies).logger),
          }
        : { token, useFactory: () => makePinoLogger(options.logger) },
  };
}
