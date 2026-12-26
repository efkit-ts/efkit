import type * as Context from "effect/Context";
import type { ModuleClass } from "../types/core.js";
import { ModuleEffectContext } from "../contracts/abstracts/module-effect-context.js";

type Project = (
  owner: ModuleClass,
  incoming: Context.Context<never>,
) => Context.Context<never> | undefined;

/** The default `ModuleEffectContext`; the runtime session attaches its projection when the application opens. */
export class EffectModuleEffectContext extends ModuleEffectContext {
  #project: Project | undefined;
  #affects: ((owner: ModuleClass) => boolean) | undefined;

  attach(project: Project, affects: (owner: ModuleClass) => boolean): void {
    if (this.#project) {
      throw new Error("Module Effect context is already initialized");
    }
    this.#project = project;
    this.#affects = affects;
  }

  override project(
    owner: ModuleClass,
    incoming: Context.Context<never>,
  ): Context.Context<never> | undefined {
    if (!this.#project) {
      throw new Error("Module Effect context is not initialized");
    }
    return this.#project(owner, incoming);
  }

  override affects(owner: ModuleClass): boolean {
    if (!this.#affects) {
      throw new Error("Module Effect context is not initialized");
    }
    return this.#affects(owner);
  }
}
