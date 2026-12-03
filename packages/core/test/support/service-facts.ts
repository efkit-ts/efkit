import type { Class, Token } from "../../src/contracts.js";

/**
 * Defines the `serviceKey` fact the way the compiler emits it: an immutable own
 * property of the class. Fixture classes call `serviceKey(Token, this)` to
 * emulate the compiler's rewrite.
 */
export function serviceFacts(target: Class, ...tokens: readonly Token[]): void {
  Object.defineProperty(target, Symbol.for("effex:service-dependencies"), {
    value: Object.freeze({ dependencies: () => tokens }),
  });
}
