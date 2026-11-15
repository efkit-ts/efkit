export { defineInjection } from "./decorators/define-injection.js";
export { metadata } from "./metadata/metadata.js";
export { MetadataRegistry } from "./services/metadata-registry.js";
export { SetMetadata } from "./decorators/set-metadata.js";
export { GetMetadata } from "./decorators/get-metadata.js";
export { applyDecorators, createToken } from "@effex/utils";
export type { TypedToken } from "@effex/utils";
export type {
  MetadataDecorator,
  ComposableDecorator,
  ComposedDecorator,
} from "./types/metadata-decorator.js";
export type { MetadataKey, MetadataReader, MetadataTarget } from "./services/metadata-registry.js";
export type {
  Awaitable,
  Class,
  ModuleClass,
  ModuleContribution,
  ModuleGraph,
  ModuleUse,
  Provider,
  ServiceClass,
  Token,
} from "./types/core.js";
