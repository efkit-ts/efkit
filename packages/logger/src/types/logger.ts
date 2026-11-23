import type { Token } from "@effex/core/contracts";
import type { Effect, Layer, Logger } from "effect";

export interface LoggerOptions<E = never, R = never> {
  readonly logger:
    | Logger.Logger<unknown, unknown>
    | Effect.Effect<Logger.Logger<unknown, unknown>, E, R>;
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
  | LoggerFactoryOptions;
