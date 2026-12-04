import { createToken } from "@efkit/utils";
import type { Adapter, AdapterOf } from "../types/adapter.js";
import type { ModuleContext, ModuleUse, Token } from "../types/core.js";
import { serviceKey } from "../runtime/service-key.js";

/**
 * Resolves the adapter one use selected, in the scope of the module that used this one, and hands
 * it to this module. Read the returned token with `module.get`. A module cannot read the providers
 * of the modules that use it, so the handoff is what lets an adapter provided there reach it.
 */
export function resolveAdapter<Options extends Adapter>(
  module: ModuleContext<Options>,
  use: ModuleUse<Options>,
): Token<AdapterOf<Options>> {
  const adapter = use.options?.adapter;
  if (adapter === undefined) {
    throw new TypeError(`${use.owner.name} must select an adapter for ${module.module.name}`);
  }
  const token = createToken<AdapterOf<Options>>(`adapter:${module.module.name}:${use.owner.name}`);
  module.useLayer(
    {
      token,
      *use() {
        return yield* serviceKey(adapter);
      },
    },
    use,
  );
  return token;
}
