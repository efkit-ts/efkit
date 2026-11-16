import { UseModule } from "@effex/core";
import { LoggerModule } from "../logger.module.js";
import { Effect, Logger } from "effect";
import type { Layer } from "effect";
import { isLayer } from "../lib/is-layer.js";
import type { LoggerModuleOptions, LoggerOptions } from "../types/logger.js";

export function UseLogger(
  options:
    | LoggerModuleOptions
    | LoggerOptions<unknown, unknown>["logger"]
    | Layer.Layer<never, unknown, unknown>,
) {
  return UseModule(
    LoggerModule,
    isLayer(options)
      ? { layer: options }
      : Logger.isLogger(options) || Effect.isEffect(options)
        ? { logger: options }
        : options,
  );
}
