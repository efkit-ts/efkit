import type { Layer } from "effect";
import { UseModule } from "@effex/core";
import { Effect, Logger } from "effect";
import type { LoggerModuleOptions, LoggerOptions } from "../types/logger.js";
import { isLayer } from "../lib/is-layer.js";
import { LoggerModule } from "../logger.module.js";

export function UseLogger(
  options:
    | LoggerModuleOptions
    | LoggerOptions<unknown, unknown>["logger"]
    | Layer.Layer<never, unknown, unknown>,
) {
  if (isLayer(options)) {
    return UseModule(LoggerModule.configure(() => ({ layer: options })));
  }
  if (Logger.isLogger(options) || Effect.isEffect(options)) {
    return UseModule(LoggerModule.configure(() => ({ logger: options })));
  }
  return UseModule(LoggerModule.configure(() => options));
}
