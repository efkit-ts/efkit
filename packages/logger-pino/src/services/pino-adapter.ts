import type { Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import type { LoggerAdapter, LoggerAdapterDefinition } from "@efkit/logger";
import type { Logger as PinoLogger } from "pino";
import { serviceKey } from "@efkit/core";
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
            *use() {
              const dependencies: unknown[] = [];
              for (const dependency of options.inject ?? []) {
                dependencies.push(yield* serviceKey(dependency));
              }
              return makePinoLogger(
                Reflect.apply(options.useFactory, undefined, dependencies).logger,
              );
            },
          }
        : {
            token,
            *use() {
              return makePinoLogger(options.logger);
            },
          },
  };
}
