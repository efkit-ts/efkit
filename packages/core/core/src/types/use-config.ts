import type * as Schema from "effect/Schema";
import type { ConfigAdapter } from "../contracts/abstracts/config-adapter.js";
import type { AdapterDefinition } from "./adapter.js";
import type { ApplicationSettings, ConfigValues } from "./configuration.js";
import type { LazyGenerator, Token } from "./core.js";

/** A `ConfigAdapter` class the decorator registers, an adapter definition, or a token the root provides. */
export type ConfigAdapterSelection = Token<ConfigAdapter> | AdapterDefinition<ConfigAdapter>;

export interface UseConfigOptions<Env = ConfigValues> {
  /** The builtin `DotenvConfigAdapter` when omitted. */
  readonly adapter?: ConfigAdapterSelection;
  /** Validates the loaded values before `use` runs; a failure fails startup. */
  readonly schema?: Schema.Decoder<Env>;
  /** Reads `LoadedConfig` and `ApplicationConfig` and returns the merged settings. */
  readonly use: LazyGenerator<ApplicationSettings>;
}
