import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleConfig,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  ModuleLifecycle,
  Provider,
  Token,
} from "./types/core.js";
import { Module } from "./decorators/module.js";

export interface ProviderModuleOptions {
  readonly provide: readonly Provider[];
}

@Module()
export class ProviderModule implements ModuleLifecycle<ProviderModuleOptions> {
  static configure<const Deps extends readonly Token[] = []>(
    factory: (...dependencies: ModuleFactoryArguments<Deps>) => ProviderModuleOptions | undefined,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof ProviderModule, ProviderModuleOptions | undefined> {
    return {
      module: ProviderModule,
      factory: factory as (...values: never[]) => ProviderModuleOptions | undefined,
      ...(inject ? { inject } : {}),
    };
  }

  onStartupInit(config: ModuleConfig<ProviderModuleOptions>, context: ApplicationHookContext) {
    for (const registration of config.registrations) {
      for (const provider of registration.options?.provide ?? []) {
        context.useLayer(provider, registration);
      }
    }
  }
}
