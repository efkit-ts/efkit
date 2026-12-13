import { deepMerge } from "@efkit/utils";
import type { ApplicationSettings, ConfigValues } from "../types/configuration.js";

/** Settings a `map` may leave out or set to `undefined`; both keep the default. */
type MappedSettings<T> = { readonly [K in keyof T]?: MappedSettings<T[K]> | undefined };

/** The adapter's loaded values, validated by the optional schema, as a `use` generator of `@UseConfig` reads them. */
export class LoadedConfig {
  constructor(readonly values: ConfigValues) {
    Object.freeze(this);
  }

  /**
   * Deep-merges the settings `map` derives from the values over `app`. Keys `map` leaves out, or
   * sets to `undefined`, keep the `app` value.
   */
  merge<Env = ConfigValues>(
    app: ApplicationSettings,
    map: (env: Env) => MappedSettings<ApplicationSettings>,
  ): ApplicationSettings {
    return deepMerge(app, map(this.values as Env)) as ApplicationSettings;
  }
}
