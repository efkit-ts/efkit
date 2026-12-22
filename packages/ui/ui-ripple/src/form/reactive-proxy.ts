import type { Tracked } from "ripple";

/**
 * Wraps a form object so template calls read a tracked form state, registering the template's
 * dependency on changes before delegating to the object.
 */
export function reactiveProxy<T extends object>(target: T, tracked: Tracked<unknown>): T {
  return new Proxy(target, {
    get(object, property, receiver) {
      const value = Reflect.get(object, property, receiver);
      if (typeof value === "function") {
        return (...args: unknown[]) => {
          void tracked.value;
          return value.apply(object, args);
        };
      }
      void tracked.value;
      return value;
    },
  });
}
