import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { ConfigAdapter } from "../contracts/abstracts/config-adapter.js";
import type { ConfigModuleOptions } from "../modules/config.module.js";
import type { ApplicationSettings } from "../types/configuration.js";
import type { ConfiguredModule, ModuleUse, Token } from "../types/core.js";
import { lazy } from "../runtime/lazy.js";
import { runFactory } from "../runtime/run-factory.js";
import { ApplicationConfig } from "../services/application-config.js";
import { LoadedConfig } from "../services/loaded-config.js";

/** How bootstrap acquires the singleton providers the adapter and the `use` generator read. */
export interface ConfigHost {
  readonly ensure: (token: Token) => Effect.Effect<unknown, unknown>;
  readonly managed: (id: string) => Token | undefined;
}

function declaredOptions(use: ModuleUse): ConfigModuleOptions {
  const declared = (use.options as ConfiguredModule<never, ConfigModuleOptions> | undefined)
    ?.options;
  const known = declared === undefined ? undefined : lazy(declared).known;
  if (!known) {
    throw new TypeError("UseConfig options must be a value, not a generator");
  }
  return known.value;
}

/**
 * Loads the adapter's values, validates them, and returns the settings the `use` generator
 * derives from them and `base`. Any failure fails startup; nothing falls back to empty settings.
 */
export function resolveSettings(
  use: ModuleUse,
  base: ApplicationSettings,
  host: ConfigHost,
): Effect.Effect<ApplicationSettings, unknown> {
  return Effect.gen(function* () {
    const options = declaredOptions(use);
    const adapter = (yield* host.ensure(options.adapter)) as ConfigAdapter | undefined;
    if (typeof adapter?.load !== "function") {
      // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      return yield* Effect.fail(new TypeError("UseConfig adapter must provide load"));
    }
    const loaded = yield* Effect.suspend(() => adapter.load());
    const values = options.schema
      ? ((yield* Schema.decodeUnknownEffect(options.schema)(loaded)) as Readonly<
          Record<string, unknown>
        >)
      : loaded;
    const config = new LoadedConfig(values);
    const settings = yield* runFactory(options.use, {
      resolve: (token) => {
        if (token === LoadedConfig) {
          return Effect.succeed(config);
        }
        if (token === ApplicationConfig) {
          return Effect.succeed(base);
        }
        return host.ensure(token);
      },
      managed: host.managed,
      subject: "UseConfig",
    });
    if (typeof settings !== "object" || settings === null) {
      // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      return yield* Effect.fail(new TypeError("UseConfig use must return application settings"));
    }
    return settings;
  });
}
