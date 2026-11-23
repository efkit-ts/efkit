import type { ModuleRuntime } from "../types/core.js";
import { DefaultModuleComposer } from "../services/default-module-composer.js";
import { EffectLifecycleRunner } from "../services/effect-lifecycle-runner.js";
import { EffectRuntimeResources } from "../services/effect-runtime-resources.js";

export function createModuleRuntime(): ModuleRuntime {
  const lifecycle = new EffectLifecycleRunner();
  return {
    lifecycle,
    composer: new DefaultModuleComposer(lifecycle),
    resources: new EffectRuntimeResources(),
  };
}
