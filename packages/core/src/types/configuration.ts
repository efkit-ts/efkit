import type { LogLevel } from "effect";

export interface ApplicationSettings {
  readonly name?: string;
  readonly logger?: {
    readonly level?: LogLevel.LogLevel;
    readonly [key: string]: unknown;
  };
  readonly environment?: string;
  readonly [key: string]: unknown;
}
