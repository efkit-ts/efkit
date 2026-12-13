import type { DecoratorTarget, ComposableDecorator, ComposedDecorator } from "../types/utils.js";

export function applyDecorators(...decorators: readonly ComposableDecorator[]): ComposedDecorator {
  return <Target extends DecoratorTarget>(target: Target, property?: unknown): Target | void => {
    let current: DecoratorTarget = target;
    let replaced = false;
    for (const decorator of decorators) {
      const replacement: unknown = Reflect.apply(decorator, undefined, [current, property]);
      if (replacement === undefined) {
        continue;
      }
      if (typeof current !== "function" || typeof replacement !== "function") {
        throw new TypeError(
          "Class and method decorators may only replace their target with a function",
        );
      }
      current = replacement;
      replaced = true;
    }
    // Replacement decorators preserve their target's declared constructor or method type.
    if (replaced) {
      return current as Target;
    }
  };
}
