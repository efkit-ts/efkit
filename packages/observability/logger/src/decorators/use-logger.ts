import type { Lazy } from "@efkit/core";
import type * as Layer from "effect/Layer";
import { UseLayer, UseModule } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import type {
  LoggerAdapterDefinition,
  LoggerModuleOptions,
  LoggerOptions,
  UseLoggerOptions,
} from "../types/logger.js";
import { isLayer } from "../lib/is-layer.js";
import { LoggerModule } from "../logger.module.js";

type LoggerInput = Layer.Layer<never, unknown, unknown> | LoggerOptions<unknown, unknown>["logger"];

function isDefinition(adapter: unknown): adapter is LoggerAdapterDefinition {
  return (
    typeof adapter === "object" && adapter !== null && "token" in adapter && "provider" in adapter
  );
}

/** The logger, its Layer, its options, or a generator that reads what it needs. */
export const UseLogger = createDecorator<UseLoggerOptions | LoggerInput>({
  name: "UseLogger",
  input: "options-first",
  decorate: (options) => {
    const value: unknown = options.known?.value;
    if (value === undefined) {
      return [UseModule(LoggerModule.configure(options as Lazy<LoggerModuleOptions>))];
    }
    if (isLayer(value)) {
      return [UseModule(LoggerModule.configure({ layer: value }))];
    }
    if (Logger.isLogger(value) || Effect.isEffect(value)) {
      return [UseModule(LoggerModule.configure({ logger: value as LoggerOptions["logger"] }))];
    }
    if (
      typeof value === "object" &&
      value !== null &&
      "adapter" in value &&
      isDefinition(value.adapter)
    ) {
      return [
        UseLayer(value.adapter.provider),
        UseModule(LoggerModule.configure({ ...value, adapter: value.adapter.token })),
      ];
    }
    return [UseModule(LoggerModule.configure(options as Lazy<LoggerModuleOptions>))];
  },
});
