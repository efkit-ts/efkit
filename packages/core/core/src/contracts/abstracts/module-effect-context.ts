import type * as Context from "effect/Context";
import type { ModuleClass } from "../../types/core.js";

/** Projects the Effect context a handler owned by a module runs with. */
export abstract class ModuleEffectContext {
  /**
   * The context a handler owned by `owner` should run with, given the
   * caller's `incoming` context: managed keys the owner cannot read are
   * removed, the owner's readable Effect-key services are added, and
   * incoming values for keys the owner can read win (so a caller's
   * `Effect.provideService` overrides survive nested dispatch). Undefined when
   * `incoming` already needs no change.
   */
  abstract project(
    owner: ModuleClass,
    incoming: Context.Context<never>,
  ): Context.Context<never> | undefined;

  /** False when `owner` sees no Effect-key provider or native Layer: dispatch skips projection. */
  abstract affects(owner: ModuleClass): boolean;
}
