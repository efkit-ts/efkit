import type * as Effect from "effect/Effect";
import type { ConfigValues } from "../../types/configuration.js";

/** Loads the raw configuration values of an application: a file, the environment or a secret store. */
export abstract class ConfigAdapter {
  abstract load(): Effect.Effect<ConfigValues, unknown>;
}
