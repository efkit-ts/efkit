import type { ConfiguredModule, ModuleClass } from "@efkit/core/contracts";
import { Module, UseModule } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UiModuleOptions } from "../types/ui.js";

/**
 * The browser's `UiModule`: it holds the routes in the module graph, which the browser reads to
 * find the page it is on. It serves nothing, so it brings no HTTP or event machinery.
 */
@Module({ visibility: "global" })
export class UiClientModule {
  static configure({
    routes,
    ...options
  }: UiModuleOptions): ConfiguredModule<typeof UiClientModule, UiModuleOptions> {
    class Configured extends UiClientModule {}
    applyDecorators(
      Module({ visibility: "global" }),
      ...routes.map((route: ModuleClass) => UseModule(route)),
    )(Configured);
    return { module: Configured, options: { ...options, routes } };
  }
}
