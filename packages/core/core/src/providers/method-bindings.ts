import type { MetadataReader } from "../services/metadata-registry.js";
import type { ServiceClass, Token } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";

export function methodBindings(service: ServiceClass, metadata: MetadataReader) {
  const bindings: { readonly token: Token; bind(receiver: object, value: unknown): void }[] = [];
  const seen = new Set<PropertyKey>();
  let prototype: object | null = service.prototype;
  while (prototype && prototype !== Object.prototype) {
    for (const key of Reflect.ownKeys(prototype)) {
      if (key === "constructor" || seen.has(key)) {
        continue;
      }
      seen.add(key);
      const method: unknown = Object.getOwnPropertyDescriptor(prototype, key)?.value;
      if (typeof method === "function") {
        const declared = metadata.get(coreMetadata.methodDependencies, method);
        if (declared) {
          bindings.push(...declared);
        }
      }
    }
    prototype = Object.getPrototypeOf(prototype);
  }
  return bindings;
}
