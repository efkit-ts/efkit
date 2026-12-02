import type { Token } from "@effex/core/contracts";
import type { AdapterDefinition } from "@effex/core/extension";
import type { Effect, Layer, Logger } from "effect";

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

export interface LoggerFactoryOptions {
  readonly inject?: readonly Token[];
  readonly useFactory: (
    ...dependencies: never[]
  ) => LoggerOptions<unknown, unknown>["logger"] | Layer.Layer<never, unknown, unknown>;
  readonly mergeWithExisting?: boolean;
}

export interface LoggerLayerOptions<E = never, R = never> {
  readonly layer: Layer.Layer<never, E, R>;
}

export type LoggerModuleOptions =
  | LoggerOptions<unknown, unknown>
  | LoggerLayerOptions<unknown, unknown>
  | LoggerFactoryOptions
  | LoggerAdapterOptions;
