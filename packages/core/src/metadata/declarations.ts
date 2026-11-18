import { MetadataRegistry } from "../services/metadata-registry.js";
import type { MetadataKey, MetadataReader, MetadataTarget } from "../services/metadata-registry.js";

class DeclarationRecord {
  constructor(
    readonly revision: number,
    readonly registry: MetadataRegistry,
    readonly previous: DeclarationRecord | undefined,
  ) {}
}

export class DeclarationMetadata extends MetadataRegistry {
  readonly #key = Symbol("effex:declarations");
  readonly #symbols = new Map<symbol, DeclarationRecord>();
  #revision = 0;

  #record(target: MetadataTarget, revision = this.#revision): DeclarationRecord | undefined {
    const stored: unknown =
      typeof target === "symbol"
        ? this.#symbols.get(target)
        : Object.getOwnPropertyDescriptor(target, this.#key)?.value;
    if (stored !== undefined && !(stored instanceof DeclarationRecord)) {
      throw new TypeError("Invalid class metadata declaration");
    }
    let record = stored;
    while (record && record.revision > revision) {
      record = record.previous;
    }
    return record;
  }

  #compiled<T>(key: MetadataKey<T>, target: MetadataTarget): PropertyDescriptor | undefined {
    if (typeof target === "symbol") {
      return undefined;
    }
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    return descriptor && "value" in descriptor && !descriptor.writable && !descriptor.configurable
      ? descriptor
      : undefined;
  }

  #write(target: MetadataTarget, update: (registry: MetadataRegistry) => void): void {
    const previous = this.#record(target);
    const registry = previous?.registry.fork() ?? new MetadataRegistry();
    update(registry);
    const record = new DeclarationRecord(this.#revision + 1, registry, previous);
    if (typeof target === "symbol") {
      this.#symbols.set(target, record);
    } else {
      Object.defineProperty(target, this.#key, { value: record, configurable: true });
    }
    this.#revision = record.revision;
  }

  get<T>(key: MetadataKey<T>, target: MetadataTarget): T | undefined {
    return this.#get(key, target, this.#revision);
  }

  has(key: MetadataKey<unknown>, target: MetadataTarget): boolean {
    return this.#has(key, target, this.#revision);
  }

  #get<T>(key: MetadataKey<T>, target: MetadataTarget, revision: number): T | undefined {
    const registry = this.#record(target, revision)?.registry;
    if (registry?.has(key, target)) {
      return registry.get(key, target);
    }
    const value: unknown = this.#compiled(key, target)?.value;
    return value as T | undefined;
  }

  #has(key: MetadataKey<unknown>, target: MetadataTarget, revision: number): boolean {
    return (
      (this.#record(target, revision)?.registry.has(key, target) ?? false) ||
      this.#compiled(key, target) !== undefined
    );
  }

  set<T>(key: MetadataKey<T>, target: MetadataTarget, value: NoInfer<T>): void {
    this.#write(target, (registry) => registry.set(key, target, value));
  }

  add<T>(
    key: MetadataKey<readonly T[]>,
    target: MetadataTarget,
    value: NoInfer<T>,
    prepend = false,
  ): void {
    this.#write(target, (registry) => registry.add(key, target, value, prepend));
  }

  fork(): MetadataRegistry {
    return new MetadataRegistry(this.snapshot());
  }

  snapshot(): MetadataReader {
    const revision = this.#revision;
    return Object.freeze({
      get: <T>(key: MetadataKey<T>, target: MetadataTarget): T | undefined =>
        this.#get(key, target, revision),
      has: (key: MetadataKey<unknown>, target: MetadataTarget): boolean =>
        this.#has(key, target, revision),
    });
  }
}
