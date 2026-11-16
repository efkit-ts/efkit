import type { LogLevel } from "effect";

export interface ApplicationSettings {
  readonly name?: string;
  readonly logLevel?: LogLevel.LogLevel;
  readonly environment?: string;
  readonly [key: string]: unknown;
}
