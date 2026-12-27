import type { LevelHost } from "../types/level.js";

/** Defines a decorated instance property as a getter backed by a controller on the host. */
export function defineProperty<T>(
  context: ClassFieldDecoratorContext,
  setup: (host: LevelHost) => () => T,
): void {
  if (context.kind !== "field" || context.static || context.private) {
    throw new Error("Efkit Lit decorators can only decorate instance fields");
  }
  context.addInitializer(function (this: unknown) {
    const host = this as LevelHost;
    const get = setup(host);
    Object.defineProperty(host, context.name, {
      configurable: true,
      enumerable: true,
      get,
    });
  });
}
