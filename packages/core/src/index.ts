export { ProviderModule } from "./provider.module.js";
export { UseModule } from "./decorators/use-module.js";
export { UseProvider } from "./decorators/use-provider.js";
export { DIContainer } from "./contracts/abstracts/di-container.js";
export { MetadataRegistry } from "./services/metadata-registry.js";
export { createModuleRuntime } from "./runtime/create-module-runtime.js";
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
  Awaitable,
  Class,
  ClassProvider,
  EffectProvider,
  FactoryProvider,
  InjectionToken,
  LifecycleContext,
  ModuleRegistration,
  ModuleConfiguration,
  ModuleOptionsDefinition,
  ModuleVisibility,
  ModuleComposer,
  ModuleDefinition,
  ModuleRuntime,
  Provider,
  ServiceClass,
  RuntimeResources,
  RuntimeServices,
  Token,
  ValueProvider,
} from "./types/core.js";
export type { LifecycleStore } from "./services/lifecycle-store.js";
export { Module } from "./decorators/module.js";
