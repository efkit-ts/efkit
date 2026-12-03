import type { Token } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { metadata } from "../metadata/metadata.js";

/** Declare a method dependency and preserve bindings on a replaced method. */
export function methodDependency<T>(
  method: Function,
  token: Token<T>,
  validate?: (value: T) => void,
  source?: Function,
): (receiver: object) => T {
  const values = new WeakMap<object, T>();
  for (const binding of source
    ? (metadata.get(coreMetadata.methodDependencies, source) ?? [])
    : []) {
    metadata.add(coreMetadata.methodDependencies, method, binding);
  }
  metadata.add(coreMetadata.methodDependencies, method, {
    token,
    bind: (receiver, value) => {
      validate?.(value as T);
      values.set(receiver, value as T);
    },
  });
  return (receiver) => {
    if (!values.has(receiver)) {
      throw new Error("Decorated method requires an instance constructed by Effex DI");
    }
    return values.get(receiver) as T;
  };
}
