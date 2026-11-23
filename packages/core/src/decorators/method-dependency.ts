import type { Token } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { metadata } from "../metadata/metadata.js";

/** Declare a DI dependency of a method decorator without changing the method signature. */
export function methodDependency<T>(method: Function, token: Token<T>): (receiver: object) => T {
  const values = new WeakMap<object, T>();
  metadata.add(coreMetadata.methodDependencies, method, {
    token,
    bind: (receiver, value) => values.set(receiver, value as T),
  });
  return (receiver) => {
    if (!values.has(receiver)) {
      throw new Error("Decorated method requires an instance constructed by Effex DI");
    }
    return values.get(receiver) as T;
  };
}
