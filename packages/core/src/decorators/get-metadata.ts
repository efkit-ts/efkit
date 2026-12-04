import { resolveDecoratorTarget } from "@efkit/utils";
import type { MetadataKey } from "../services/metadata-registry.js";
import type { MetadataDecorator } from "../types/metadata-decorator.js";
import { metadata } from "../metadata/metadata.js";

export function GetMetadata<T>(
  key: MetadataKey<T>,
  receive: (value: T | undefined) => void,
): MetadataDecorator {
  return (target, property): void => {
    receive(metadata.get(key, resolveDecoratorTarget(target, property)));
  };
}
