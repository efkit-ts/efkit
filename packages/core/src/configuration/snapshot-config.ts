export function snapshotConfig<T>(value: T): T {
  const copies = new WeakMap<object, unknown>();
  const copy = (input: unknown): unknown => {
    if (!input || typeof input !== "object") {
      return input;
    }
    const previous = copies.get(input);
    if (previous) {
      return previous;
    }
    if (Array.isArray(input)) {
      const result: unknown[] = [];
      copies.set(input, result);
      for (const entry of input) {
        result.push(copy(entry));
      }
      return Object.freeze(result);
    }
    if (
      Object.getPrototypeOf(input) !== Object.prototype &&
      Object.getPrototypeOf(input) !== null
    ) {
      return input;
    }
    const result: Record<string, unknown> = {};
    copies.set(input, result);
    for (const [key, entry] of Object.entries(input)) {
      Object.defineProperty(result, key, { value: copy(entry), enumerable: true });
    }
    return Object.freeze(result);
  };
  // Plain configuration data keeps its structural type after snapshotting.
  return copy(value) as T;
}
