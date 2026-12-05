import type { LogLevel } from "effect";

/** Host settings, owned by core and app. */
export interface ApplicationHostSettings {
  readonly name?: string;
  readonly environment?: string;
  readonly logger?: { readonly level?: LogLevel.LogLevel };
}

export interface ApplicationHostConfig {
  readonly app?: ApplicationHostSettings;
}

/** Module-owned settings, keyed exactly as in application options. */
export interface ApplicationModuleSettings {}

export type ApplicationSettings = Readonly<
  ApplicationHostConfig & Partial<ApplicationModuleSettings>
>;
