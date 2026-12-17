import type { Token } from "@efkit/core/contracts";

/** The `serviceKey` fact the compiler emits for a class and its tokens; the unit project runs without the compiler. */
export function serviceFacts(target: object, ...tokens: readonly Token[]) {
  Object.defineProperty(target, Symbol.for("efkit:service-dependencies"), {
    value: Object.freeze({ dependencies: () => tokens }),
  });
}
