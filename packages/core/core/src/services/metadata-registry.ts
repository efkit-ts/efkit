import type { DecoratorTarget, TypedToken } from "@efkit/utils";

export type MetadataKey<T> = TypedToken<T>;
export type MetadataTarget = DecoratorTarget;

export interface MetadataReader {
  get<T>(key: MetadataKey<T>, target: MetadataTarget): T | undefined;
  has(key: MetadataKey<unknown>, target: MetadataTarget): boolean;
}

interface MetadataNode {
  readonly value: unknown;
  readonly next: MetadataNode | undefined;
}

interface MetadataRecord {
  readonly owner: symbol;
  readonly values: Map<symbol, unknown>;
}

class MetadataSequence {
  #values: readonly unknown[] | undefined;

  constructor(
    private readonly base: readonly unknown[],
    private readonly before?: MetadataNode,
    private readonly after?: MetadataNode,
    private readonly length = base.length,
  ) {}

  add(value: unknown, prepend: boolean): MetadataSequence {
    const node = { value, next: prepend ? this.before : this.after };
    return new MetadataSequence(
      this.base,
      prepend ? node : this.before,
      prepend ? this.after : node,
      this.length + 1,
    );
  }

  values(): readonly unknown[] {
    if (this.#values) {
      return this.#values;
    }
    const values = Array.from<unknown>({ length: this.length });
    let index = 0;
    for (let node = this.before; node; node = node.next) {
      values[index++] = node.value;
    }
    for (const value of this.base) {
      values[index++] = value;
    }
    let end = this.length - 1;
    for (let node = this.after; node; node = node.next) {
      values[end--] = node.value;
    }
    this.#values = Object.freeze(values);
    return this.#values;
  }
}

function metadataValue<T>(value: unknown): T | undefined {
  return (value instanceof MetadataSequence ? value.values() : value) as T | undefined;
}

export class MetadataRegistry implements MetadataReader {
  #owner = Symbol();
  #records = new Map<MetadataTarget, MetadataRecord>();
  #snapshot: MetadataReader | undefined;

  constructor(private readonly source?: MetadataReader) {}

  #ownedRecord(target: MetadataTarget): MetadataRecord {
    if (this.#snapshot) {
      this.#records = new Map(this.#records);
      this.#snapshot = undefined;
    }
    const previous = this.#records.get(target);
    if (previous?.owner === this.#owner) {
      return previous;
    }
    const record = { owner: this.#owner, values: new Map(previous?.values) };
    this.#records.set(target, record);
    return record;
  }

  get<T>(key: MetadataKey<T>, target: MetadataTarget): T | undefined {
    const record = this.#records.get(target);
    const value = record?.values.get(key);
    return value !== undefined || record?.values.has(key)
      ? metadataValue<T>(value)
      : this.source?.get(key, target);
  }

  has(key: MetadataKey<unknown>, target: MetadataTarget): boolean {
    return (
      (this.#records.get(target)?.values.has(key) ?? false) ||
      (this.source?.has(key, target) ?? false)
    );
  }

  set<T>(key: MetadataKey<T>, target: MetadataTarget, value: NoInfer<T>): void {
    if (this.has(key, target)) {
      throw new Error(`Metadata already defined: ${key.description}`);
    }
    this.#ownedRecord(target).values.set(key, value);
  }

  add<T>(
    key: MetadataKey<readonly T[]>,
    target: MetadataTarget,
    value: NoInfer<T>,
    prepend = false,
  ): void {
    const previous = this.#records.get(target);
    const stored = previous?.values.get(key);
    const sequence =
      stored instanceof MetadataSequence
        ? stored
        : new MetadataSequence([...(this.get(key, target) ?? [])]);
    this.#ownedRecord(target).values.set(key, sequence.add(value, prepend));
  }

  fork(): MetadataRegistry {
    const copy = new MetadataRegistry(this.source);
    for (const [target, record] of this.#records) {
      copy.#records.set(target, record);
    }
    this.#owner = Symbol();
    return copy;
  }

  snapshot(): MetadataReader {
    if (this.#snapshot) {
      return this.#snapshot;
    }
    const records = this.#records;
    // A new token invalidates write ownership without visiting each shared record.
    this.#owner = Symbol();
    const source = this.source;
    this.#snapshot = Object.freeze({
      get<T>(key: MetadataKey<T>, target: MetadataTarget): T | undefined {
        const record = records.get(target);
        const value = record?.values.get(key);
        return value !== undefined || record?.values.has(key)
          ? metadataValue<T>(value)
          : source?.get(key, target);
      },
      has(key: MetadataKey<unknown>, target: MetadataTarget): boolean {
        return (
          (records.get(target)?.values.has(key) ?? false) || (source?.has(key, target) ?? false)
        );
      },
    });
    return this.#snapshot;
  }
}
