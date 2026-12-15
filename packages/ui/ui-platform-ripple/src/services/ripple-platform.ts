import type { ConfiguredModule, ModuleContext, ModuleLifecycle } from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { UiRenderer } from "@efkit/ui-platform";
import { runtime } from "@ripple-ts/adapter-node";
import type { RippleRendererOptions } from "./ripple-options.js";
import { RippleActions } from "./ripple-actions.js";
import { RippleRenderer } from "./ripple-renderer.js";
import { RippleRpc } from "./ripple-rpc.js";

/**
 * Provides the Ripple renderer to every module, so each page's route handler reads it, and
 * serves the server functions it is configured with. Import it from the application:
 * `@UseModule(RipplePlatform.configure({ serverFunctions }))`.
 */
@Module({ visibility: "global" })
@UseHttp({ handlers: [RippleActions] })
export class RipplePlatform implements ModuleLifecycle<RippleRendererOptions> {
  static configure(
    options: RippleRendererOptions,
  ): ConfiguredModule<typeof RipplePlatform, RippleRendererOptions> {
    return { module: RipplePlatform, options };
  }

  onStartupInit(module: ModuleContext<RippleRendererOptions>) {
    const { serverFunctions = {} } = module.uses[0]?.options ?? {};
    module.useLayer(RippleRpc, RippleRpc.from(serverFunctions, runtime));
    module.useLayer(UiRenderer, new RippleRenderer());
  }
}
