import { resolveDecoratorTarget } from "@efkit/utils";
import type { MetadataKey } from "../services/metadata-registry.js";
import type { MetadataDecorator } from "../types/metadata-decorator.js";
import { metadata } from "../metadata/metadata.js";

export function SetMetadata<T>(key: MetadataKey<T>, value: NoInfer<T>): MetadataDecorator {
  return (target, property): void => {
    metadata.set(key, resolveDecoratorTarget(target, property), value);
  };
}
