import * as Context from "effect/Context";
import type { ModuleClass, ModuleGraph, ModuleUse } from "../types/core.js";

export class ModuleContext {
  static readonly key = Context.Service<ModuleContext, ModuleContext>("efkit/ModuleContext");

  constructor(
    readonly graph: ModuleGraph,
    readonly module: ModuleClass | undefined,
  ) {
    Object.freeze(this);
  }

  forModule(module: ModuleClass | undefined): ModuleContext {
    return new ModuleContext(this.graph, module);
  }
  context(): Context.Context<ModuleContext> {
    return Context.make(ModuleContext.key, this);
  }

  getRegistrations(
    module: ModuleClass | undefined = this.module,
    owner?: ModuleClass,
  ): readonly ModuleUse[] {
    if (!module) {
      throw new Error("Current module is ambiguous for a shared provider");
    }
    return Object.freeze(
      this.graph.uses
        .filter((use) => use.module === module && (owner === undefined || use.owner === owner))
        .map((use) => Object.freeze({ ...use })),
    );
  }

  getRegistrationScopes(
    module: ModuleClass | undefined = this.module,
  ): ReadonlyMap<ModuleClass, readonly ModuleUse[]> {
    const scopes = new Map<ModuleClass, ModuleUse[]>();
    for (const use of this.getRegistrations(module)) {
      const group = scopes.get(use.owner) ?? [];
      group.push(use);
      scopes.set(use.owner, group);
    }
    return new Map([...scopes].map(([owner, uses]) => [owner, Object.freeze(uses)]));
  }
}
