import * as Effect from "effect/Effect";
import * as Scope from "effect/Scope";
import type { Operation } from "../types/operation.js";
import { OperationScope } from "../contracts/abstracts/operation-scope.js";
import { CurrentOperation } from "./current-operation.js";

/** The default `OperationScope`: enabled when the application has request providers. */
const enabledKey = Symbol.for("efkit.core/operation-scope-enabled");

export class EffectOperationScope extends OperationScope {
  #enabled = false;

  constructor() {
    super();
    (this as unknown as Record<symbol, unknown>)[enabledKey] = false;
  }

  enable(): void {
    this.#enabled = true;
    (this as unknown as Record<symbol, unknown>)[enabledKey] = true;
  }

  run<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
    if (!this.#enabled) {
      return effect;
    }
    return Effect.withFiber((fiber) => {
      if (fiber.getRef(CurrentOperation)) {
        return effect;
      }
      const operation: Operation = { scope: Scope.makeUnsafe(), cache: new Map() };
      return Effect.onExitPrimitive(
        Effect.provideService(effect, CurrentOperation, operation),
        (exit) => Scope.closeUnsafe(operation.scope, exit),
      );
    });
  }
}
