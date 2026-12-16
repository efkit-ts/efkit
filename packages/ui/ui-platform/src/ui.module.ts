import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleClass,
  ModuleContext,
  ModuleLifecycle,
} from "@efkit/core/contracts";
import { Module, serviceKey, UseModule } from "@efkit/core";
import { DIContainer, OperationScope } from "@efkit/core/contracts";
import { applyDecorators } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import type { UiModuleOptions, UiPlatformContract } from "./types/ui.js";
import { createUiServer } from "./services/render-page.js";
import { readPlan } from "./services/ui-plan.js";
import { UiPlatform } from "./services/ui-platform.js";
import { UiServer } from "./services/ui-server.js";

/**
 * Builds the serving side of the pages `@UseUi` mounts, through the application's renderer.
 * Global, so every module's handlers read `UiServer`; the configured module imports the pages,
 * so it resolves each page's instance.
 */
@Module({ visibility: "global" })
@UseModule(EventModule.configure({}))
export class UiModule implements ModuleLifecycle<UiModuleOptions> {
  static configure({
    routes,
    ...options
  }: UiModuleOptions): ConfiguredModule<typeof UiModule, UiModuleOptions> {
    class Configured extends UiModule {}
    applyDecorators(
      Module({ visibility: "global" }),
      UseModule(EventModule.configure({})),
      ...routes.map((route: ModuleClass) => UseModule(route)),
    )(Configured);
    return { module: Configured, options: { ...options, routes } };
  }

  onStartupInit(module: ModuleContext<UiModuleOptions>, app: ApplicationHookContext) {
    const plan = readPlan(module.uses, app.metadata);
    module.useLayer({
      token: UiServer,
      *use() {
        const renderer: UiPlatformContract = yield* serviceKey(UiPlatform);
        const operations = yield* serviceKey(OperationScope);
        const container = yield* serviceKey(DIContainer);
        return createUiServer(plan, container, renderer, operations);
      },
    });
  }
}
