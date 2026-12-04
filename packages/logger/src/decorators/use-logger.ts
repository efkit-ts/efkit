import type { Token } from "@efkit/core/contracts";
import type { Layer } from "effect";
import { UseLayer, UseModule } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import { Effect, Logger } from "effect";
import type {
  LoggerAdapter,
  LoggerAdapterDefinition,
  LoggerModuleOptions,
  LoggerOptions,
  UseLoggerAdapterOptions,
} from "../types/logger.js";
import { isLayer } from "../lib/is-layer.js";
import { LoggerModule } from "../logger.module.js";

function isDefinition(
  adapter: Token<LoggerAdapter> | LoggerAdapterDefinition,
): adapter is LoggerAdapterDefinition {
  return (
    typeof adapter === "object" && adapter !== null && "token" in adapter && "provider" in adapter
  );
}

export function UseLogger(
  options:
    | LoggerModuleOptions
    | UseLoggerAdapterOptions
    | LoggerOptions<unknown, unknown>["logger"]
    | Layer.Layer<never, unknown, unknown>,
) {
  if (isLayer(options)) {
    return UseModule(LoggerModule.configure(() => ({ layer: options })));
  }
  if (Logger.isLogger(options) || Effect.isEffect(options)) {
    return UseModule(LoggerModule.configure(() => ({ logger: options })));
  }
  if ("adapter" in options) {
    const adapter = options.adapter;
    const definition = isDefinition(adapter) ? adapter : undefined;
    return applyDecorators(
      ...(definition ? [UseLayer(definition.provider)] : []),
      UseModule(
        LoggerModule.configure(() => ({
          ...options,
          adapter: isDefinition(adapter) ? adapter.token : adapter,
        })),
      ),
    );
  }
  return UseModule(LoggerModule.configure(() => options));
}
