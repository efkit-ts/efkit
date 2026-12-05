import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleConfig,
  ModuleLifecycle,
  Provider,
} from "./types/core.js";
import type { LazyOptions } from "./types/lazy-options.js";
import { Module } from "./decorators/module.js";

export interface ProviderModuleOptions {
  readonly provide: readonly Provider[];
}

@Module()
export class ProviderModule implements ModuleLifecycle<ProviderModuleOptions> {
  static configure(
    options: LazyOptions<ProviderModuleOptions | undefined>,
  ): ConfiguredModule<typeof ProviderModule, ProviderModuleOptions | undefined> {
    return { module: ProviderModule, options };
  }

  onStartupInit(config: ModuleConfig<ProviderModuleOptions>, context: ApplicationHookContext) {
    for (const registration of config.registrations) {
      for (const provider of registration.options?.provide ?? []) {
        context.useLayer(provider, registration);
      }
    }
  }
}
