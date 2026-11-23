export { ProviderModule } from "./provider.module.js";
export { UseModule } from "./decorators/use-module.js";
export { moduleOptions } from "./decorators/module-options.js";
export { isConfigurable } from "./composition/is-configurable.js";
export { UseLayer } from "./decorators/use-layer.js";
export { invoke } from "./runtime/invoke.js";
export type { InvocationResult } from "./types/invocation.js";
export { DIContainer } from "./contracts/abstracts/di-container.js";
export { MetadataRegistry } from "./services/metadata-registry.js";
export { documentation } from "./metadata/documentation.js";
export { createModuleRuntime } from "./runtime/create-module-runtime.js";
export { createModuleRuntime as createModuleCoordinator } from "./runtime/create-module-runtime.js";
export { moduleLayer } from "./runtime/module-layer.js";
export { runLifecycle } from "./runtime/run-lifecycle.js";
export { CurrentLifecycle } from "./services/current-lifecycle.js";
export { ApplicationConfig } from "./services/application-config.js";
export { ConfigService } from "./services/config-service.js";
export { ConfigService as SettingsService } from "./services/config-service.js";
export { ModuleContext } from "./services/module-context.js";
export { ModuleContext as ModuleInfo } from "./services/module-context.js";
export { LoggingService } from "./services/logging-service.js";
export type { ApplicationSettings } from "./types/configuration.js";
export type { LifecycleInfo } from "./services/current-lifecycle.js";
export type { EffectLifecycle } from "./types/effect-lifecycle.js";
export { SetMetadata } from "./decorators/set-metadata.js";
export { GetMetadata } from "./decorators/get-metadata.js";
export { applyDecorators, createToken } from "@effex/utils";
export type { TypedToken } from "@effex/utils";
export type {
  MetadataDecorator,
  ComposableDecorator,
  ComposedDecorator,
} from "./types/metadata-decorator.js";
export type { MetadataKey, MetadataTarget } from "./services/metadata-registry.js";
export type { ProviderModuleOptions } from "./provider.module.js";
export type {
  ApplicationContext,
  ApplicationHookContext,
  Awaitable,
  Class,
  ClassProvider,
  ConfigurableModule,
  EffectProvider,
  LayerProvider,
  FactoryProvider,
  InjectionToken,
  LifecycleContext,
  ModuleRegistration,
  ModuleConfiguration,
  ModuleOptionsDefinition,
  ModuleOptionsDeclaration,
  ModuleLifecycle,
  ModuleVisibility,
  ModuleComposer,
  ModuleDefinition,
  ModuleContribution,
  ModuleExecution,
  ModuleRuntime,
  ModuleCoordinator,
  Provider,
  ServiceClass,
  RuntimeResources,
  RuntimeServices,
  Token,
  ValueProvider,
} from "./types/core.js";
export type { LifecycleStore } from "./services/lifecycle-store.js";
export type { LifecycleStore as LifecycleState } from "./services/lifecycle-store.js";
export { Module } from "./decorators/module.js";
