import type * as LogLevel from "effect/LogLevel";

/** The raw values a configuration adapter loaded, before any schema runs. */
export type ConfigValues = Readonly<Record<string, unknown>>;

/** Host settings, owned by core and app. */
export interface ApplicationHostSettings {
  /** The application's identity; the CloudEvents prefix `com.<name>` derives from it. */
  readonly name?: string;
  readonly environment?: string;
  /** A named IANA zone, such as `Asia/Bangkok`: the zone of schedules that name none. */
  readonly timezone?: string;
  /** A language subtag (`en`) or a language-region tag (`en-US`). */
  readonly locale?: string;
  readonly logger?: {
    readonly level?: LogLevel.LogLevel;
    /** Effect's console logger used when no logger adapter replaces it. */
    readonly format?: "pretty" | "json" | "logfmt";
  };
}

export interface ApplicationHostConfig {
  readonly app?: ApplicationHostSettings;
}

/** Module-owned settings, keyed exactly as in application options. */
export interface ApplicationModuleSettings {}

export type ApplicationSettings = Readonly<
  ApplicationHostConfig & Partial<ApplicationModuleSettings>
>;
