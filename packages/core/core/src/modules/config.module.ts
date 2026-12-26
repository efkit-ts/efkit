import type * as Schema from "effect/Schema";
import type { ConfigAdapter } from "../contracts/abstracts/config-adapter.js";
import type { ApplicationSettings } from "../types/configuration.js";
import type { ConfiguredModule, LazyGenerator, Token } from "../types/core.js";
import { Module } from "../decorators/module.js";

/** What `@UseConfig` declares, with the adapter resolved to its token. */
export interface ConfigModuleOptions {
  readonly adapter: Token<ConfigAdapter>;
  readonly schema?: Schema.Decoder<unknown>;
  readonly use: LazyGenerator<ApplicationSettings>;
}

/**
 * Carries the configuration declaration. Bootstrap resolves it before the host settings are
 * fixed, so the module has no hooks of its own.
 */
@Module({ rootOnly: true, unique: true })
export class ConfigModule {
  static configure(
    options: ConfigModuleOptions,
  ): ConfiguredModule<typeof ConfigModule, ConfigModuleOptions> {
    return { module: ConfigModule, options };
  }
}
