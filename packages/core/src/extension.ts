export { methodDependency } from "./decorators/method-dependency.js";
export { isConfigurable } from "./composition/is-configurable.js";
export { isModule } from "./composition/is-module.js";
export { metadata } from "./metadata/metadata.js";
export { MetadataRegistry } from "./services/metadata-registry.js";
export { BackgroundWork } from "./services/background-work.js";
export { ApplicationReadiness } from "./services/application-readiness.js";
export { SetMetadata } from "./decorators/set-metadata.js";
export { GetMetadata } from "./decorators/get-metadata.js";
export { resolveAdapter } from "./providers/resolve-adapter.js";
export { lazyModule } from "./composition/lazy-options.js";
export { lazy } from "./runtime/lazy.js";
export { createDecorator } from "./decorators/create-decorator.js";
export type { DecoratorDefinition } from "./decorators/create-decorator.js";
export { applyDecorators, createToken } from "@efkit/utils";
export type { TypedToken } from "@efkit/utils";
export type { Adapter, AdapterDefinition, AdapterOf } from "./types/adapter.js";
export type { Lazy, LazyOptions, LazyOptionsFactory } from "./types/lazy-options.js";
export type {
  MetadataDecorator,
  ComposableDecorator,
  ComposedDecorator,
} from "./types/metadata-decorator.js";
export type { MetadataKey, MetadataReader, MetadataTarget } from "./services/metadata-registry.js";
export type {
  Awaitable,
  Class,
  ConfigurableModule,
  ModuleClass,
  ModuleGraph,
  ModuleContext,
  ModuleLifecycle,
  ModuleUse,
  Provider,
  ServiceClass,
  Token,
} from "./types/core.js";
