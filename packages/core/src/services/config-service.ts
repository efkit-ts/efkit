import { Context, Effect, Layer, References } from "effect";
import { snapshotConfig } from "../configuration/snapshot-config.js";
import { ApplicationConfig } from "./application-config.js";
import type { ApplicationSettings } from "../types/configuration.js";

export class ConfigService {
  static readonly key = Context.Service<ConfigService, ConfigService>("effex/ConfigService");

  constructor(
    readonly snapshot: ApplicationSettings,
    private readonly options: readonly unknown[] | undefined,
  ) {
    Object.freeze(this);
  }

  static make(values: ApplicationSettings, options: readonly unknown[] = []) {
    return Effect.sync(
      () => new ConfigService(snapshotConfig(values), Object.freeze([...options])),
    );
  }
  static layer(values: ApplicationSettings) {
    return Layer.effectContext(
      ConfigService.make(values).pipe(Effect.map((service) => service.context())),
    );
  }
  forModule(options: readonly unknown[] | undefined, global = false): ConfigService {
    return new ConfigService(this.snapshot, global ? Object.freeze([this.snapshot]) : options);
  }
  get app(): ApplicationSettings {
    return this.snapshot;
  }
  get module(): readonly unknown[] {
    if (!this.options) {
      throw new Error("Current module configuration is ambiguous for a shared provider");
    }
    return this.options;
  }
  getAppConfig(): ApplicationSettings {
    return this.app;
  }
  getModuleConfig(): readonly unknown[] {
    return this.module;
  }
  context(): Context.Context<ConfigService> {
    const context = Context.make(ConfigService.key, this).pipe(
      Context.add(ApplicationConfig, this.snapshot),
    );
    return this.snapshot.logger?.level === undefined
      ? context
      : Context.add(context, References.MinimumLogLevel, this.snapshot.logger.level);
  }
}
