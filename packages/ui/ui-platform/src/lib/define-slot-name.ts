/** Gives a class that provides a slot the static `slot()` that returns the slot's name. */
export function defineSlotName(target: object, name: string): void {
  if (Object.hasOwn(target, "slot")) {
    throw new TypeError(
      `${(target as { name?: string }).name ?? "A slot class"} already has a static slot`,
    );
  }
  Object.defineProperty(target, "slot", {
    value: () => name,
    writable: false,
    enumerable: false,
    configurable: true,
  });
}
