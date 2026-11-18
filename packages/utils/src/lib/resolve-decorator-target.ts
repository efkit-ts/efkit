import type { DecoratorTarget } from "../types/utils.js";

function findMethod(target: object, property: string | number | symbol): object | undefined {
  let owner: object | null = target;
  while (owner !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, property);
    if (descriptor) {
      const method: unknown = descriptor.value;
      return typeof method === "function" ? method : undefined;
    }
    owner = Object.getPrototypeOf(owner);
  }
}

export function resolveDecoratorTarget(
  target: DecoratorTarget,
  property?: unknown,
): DecoratorTarget {
  if (property === undefined) {
    return target;
  }
  if (property && typeof property === "object" && "kind" in property) {
    if ((property.kind === "class" || property.kind === "method") && typeof target === "function") {
      return target;
    }
    throw new TypeError("Metadata decorators support classes and methods");
  }
  if (
    typeof target !== "symbol" &&
    (typeof property === "string" || typeof property === "number" || typeof property === "symbol")
  ) {
    const method = findMethod(target, property);
    if (method) {
      return method;
    }
    throw new TypeError(`Metadata property ${String(property)} must refer to a method`);
  }
  throw new TypeError("Invalid metadata decorator target or property");
}
