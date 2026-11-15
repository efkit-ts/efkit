import { DefaultModuleComposer } from "../services/default-module-composer.js";
import { EffectRuntimeResources } from "../services/effect-runtime-resources.js";
import { EffectLifecycleRunner } from "../services/effect-lifecycle-runner.js";
import type { ModuleRuntime } from "../types/core.js";

export function createModuleRuntime(): ModuleRuntime {
  const lifecycle = new EffectLifecycleRunner();
  return {
    lifecycle,
    composer: new DefaultModuleComposer(lifecycle),
    resources: new EffectRuntimeResources(),
  };
}
