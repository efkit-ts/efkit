import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as References from "effect/References";
import type {
  ApplicationHostConfig,
  ApplicationModuleSettings,
  ApplicationSettings,
} from "../types/configuration.js";
import type { ModuleClass } from "../types/core.js";
import { snapshotConfig } from "../configuration/snapshot-config.js";
import { ApplicationConfig } from "./application-config.js";

/** What one module may read under its own identity key; `key` is absent for a module without identity. */
export interface ModuleSetting {
  readonly module: ModuleClass;
  readonly key: string | undefined;
  /** `undefined` until the application supplies the key. */
  readonly value: unknown;
}

const noHostSettings: ApplicationHostConfig = Object.freeze({});
/** ISO 639 letters, then an ISO 3166-1 or UN M.49 region: `en`, `en-US`, `es-419`. */
const localeTag = /^[a-z]{2,3}(?:-[a-z]{2}|-\d{3})?$/i;
const formats = {
  pretty: Logger.consolePretty(),
  json: Logger.consoleJson,
  logfmt: Logger.consoleLogFmt,
} satisfies Record<string, Logger.Logger<unknown, void>>;

export class ConfigService {
  static readonly key = Context.Service<ConfigService, ConfigService>("efkit/ConfigService");
  static readonly pending = Symbol("efkit:pending-module-config");

  constructor(
    /** Host settings. A module reads its own settings with `getModuleSetting`. */
    readonly snapshot: ApplicationHostConfig,
    private readonly options: readonly unknown[] | undefined | typeof ConfigService.pending,
    private readonly setting: ModuleSetting | "ambiguous" | undefined,
    /** The complete settings; a module-scoped service carries only its `snapshot`. */
    private readonly application: ApplicationSettings = snapshot,
  ) {
    Object.freeze(this);
  }

  static make(values: ApplicationSettings, options: readonly unknown[] = []) {
    return Effect.sync(() => {
      const format = values.app?.logger?.format;
      if (format !== undefined && !Object.hasOwn(formats, format)) {
        throw new TypeError('app.logger.format must be "pretty", "json" or "logfmt"');
      }
      const locale = values.app?.locale;
      if (locale !== undefined && (typeof locale !== "string" || !localeTag.test(locale))) {
        throw new TypeError(
          'app.locale must be a language subtag ("en") or a language-region tag ("en-US")',
        );
      }
      const application = snapshotConfig(values);
      const app = application.app;
      return new ConfigService(
        app === undefined ? noHostSettings : { app },
        Object.freeze([...options]),
        undefined,
        application,
      );
    });
  }
  static layer(values: ApplicationSettings) {
    return Layer.effectContext(
      ConfigService.make(values).pipe(Effect.map((service) => service.context())),
    );
  }
  forModule(
    options: readonly unknown[] | undefined | typeof ConfigService.pending,
    /** `module` is the caller's own setting, or `"ambiguous"` for a shared provider with several owners. */
    module?: ModuleSetting | "ambiguous",
  ): ConfigService {
    return new ConfigService(this.snapshot, options, module);
  }
  get app(): ApplicationHostConfig {
    return this.snapshot;
  }
  get module(): readonly unknown[] {
    if (this.options === ConfigService.pending) {
      throw new Error("Module configuration is not resolved during bootstrap");
    }
    if (!this.options) {
      throw new Error("Current module configuration is ambiguous for a shared provider");
    }
    return this.options;
  }
  getAppConfig(): ApplicationHostConfig {
    return this.app;
  }
  getModuleConfig(): readonly unknown[] {
    return this.module;
  }
  hasModuleSetting(key: keyof ApplicationModuleSettings): boolean {
    return this.#own(key).value !== undefined;
  }
  getModuleSetting<K extends keyof ApplicationModuleSettings>(
    key: K,
  ): ApplicationModuleSettings[K] {
    const setting = this.#own(key);
    if (setting.value === undefined) {
      throw new TypeError(
        `Module setting "${key}" is not set for ${setting.module.name}; supply it in the application options or check hasModuleSetting`,
      );
    }
    return setting.value as ApplicationModuleSettings[K];
  }
  context(): Context.Context<ConfigService> {
    let context = Context.make(ConfigService.key, this).pipe(
      Context.add(ApplicationConfig, this.application),
    );
    const logger = this.snapshot.app?.logger;
    if (logger?.level !== undefined) {
      context = Context.add(context, References.MinimumLogLevel, logger.level);
    }
    return logger?.format === undefined
      ? context
      : Context.add(context, References.CurrentLoggers, new Set([formats[logger.format]]));
  }
  /** The caller's own setting: another module's key, an unidentified caller and an ambiguous owner are rejected. */
  #own(key: string): ModuleSetting {
    const setting = this.setting;
    if (setting === "ambiguous") {
      throw new Error("Current module configuration is ambiguous for a shared provider");
    }
    if (!setting) {
      throw new TypeError(`Module setting "${key}" is not readable outside a module`);
    }
    if (setting.key === undefined) {
      throw new TypeError(
        `${setting.module.name} has no module identity: declare @Module({ namespace, name }) to read "${key}"`,
      );
    }
    if (setting.key !== key) {
      throw new TypeError(`${setting.module.name} cannot read module setting "${key}"`);
    }
    return setting;
  }
}
