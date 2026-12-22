import type { ConfiguredModule } from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import type { UiModuleOptions } from "../types/ui.js";

/**
 * The browser's `UiModule`: it holds the routes in the module graph, which the browser reads to
 * find the page it is on. It serves nothing, so it brings no HTTP or event machinery.
 */
@Module({ visibility: "global" })
export class ClientModule {
  static configure(
    options: UiModuleOptions,
  ): ConfiguredModule<typeof ClientModule, UiModuleOptions> {
    return { module: ClientModule, options };
  }
}
