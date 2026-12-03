/**
 * Core-private bindings of class services to the instances Effex constructed.
 * Instances are keyed by identity, so applications sharing one core instance
 * never share bindings and nothing needs disposal.
 */
class ServiceBindings {
  readonly #instances = new WeakMap<object, Map<object, Iterable<never, unknown>>>();

  /** Builds one reusable iterable: `yield*` returns `value` without yielding or allocating. */
  bind(receiver: object, token: object, value: unknown): void {
    const result: IteratorResult<never, unknown> = Object.freeze({ done: true, value });
    const iterator: Iterator<never, unknown> = Object.freeze({ next: () => result });
    const iterable: Iterable<never, unknown> = Object.freeze({
      [Symbol.iterator]: () => iterator,
    });
    let bindings = this.#instances.get(receiver);
    if (!bindings) {
      bindings = new Map();
      this.#instances.set(receiver, bindings);
    }
    bindings.set(token, iterable);
  }

  lookup(receiver: object, token: object): Iterable<never, unknown> | undefined {
    return this.#instances.get(receiver)?.get(token);
  }
}

export const serviceBindings = new ServiceBindings();
