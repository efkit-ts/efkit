import type { MetadataReader } from "@effex/core/contracts";
import type { MiddlewareClass, StageMethod } from "../types/events.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

function addStageMethods(
  target: MiddlewareClass,
  prototype: object,
  metadata: MetadataReader,
  seen: Set<PropertyKey>,
  methods: StageMethod[],
): void {
  const constructor: unknown = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  const marked =
    typeof constructor === "function" && metadata.has(eventMetadata.middleware, constructor);
  for (const key of Reflect.ownKeys(prototype)) {
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const method: unknown = Object.getOwnPropertyDescriptor(prototype, key)?.value;
    if (typeof method !== "function" || !marked) {
      continue;
    }
    for (const { name: stage, ...order } of metadata.get(eventMetadata.methods, method) ?? []) {
      methods.push({ middleware: target, method: key, stage, ...order });
    }
  }
}

export function methodsFor(target: MiddlewareClass, metadata: MetadataReader): StageMethod[] {
  if (!metadata.has(eventMetadata.middleware, target)) {
    throw new TypeError(`${target.name} must be marked with @Middleware()`);
  }
  const methods: StageMethod[] = [];
  const seen = new Set<PropertyKey>();
  let prototype: object | null = target.prototype;
  while (prototype && prototype !== Object.prototype) {
    addStageMethods(target, prototype, metadata, seen, methods);
    prototype = Object.getPrototypeOf(prototype);
  }
  return methods;
}
