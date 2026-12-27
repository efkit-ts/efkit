import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import type * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import type * as Logger from "effect/Logger";

export type LoggerAdapter = Logger.Logger<unknown, unknown>;

export type LoggerAdapterDefinition = AdapterDefinition<LoggerAdapter>;

export interface LoggerAdapterOptions {
  readonly adapter: Token<LoggerAdapter>;
  readonly mergeWithExisting?: boolean;
}

export type UseLoggerAdapterOptions = Omit<LoggerAdapterOptions, "adapter"> & {
  readonly adapter: Token<LoggerAdapter> | LoggerAdapterDefinition;
};

export interface LoggerOptions<E = never, R = never> {
  readonly logger: LoggerAdapter | Effect.Effect<LoggerAdapter, E, R>;
  readonly mergeWithExisting?: boolean;
}

export interface LoggerLayerOptions<E = never, R = never> {
  readonly layer: Layer.Layer<never, E, R>;
}

export type LoggerModuleOptions =
  | LoggerOptions<unknown, unknown>
  | LoggerLayerOptions<unknown, unknown>
  | LoggerAdapterOptions;

/** What `UseLogger` accepts as options: a logger, a Layer, or an adapter token or definition. */
export type UseLoggerOptions =
  | LoggerOptions<unknown, unknown>
  | LoggerLayerOptions<unknown, unknown>
  | UseLoggerAdapterOptions;
