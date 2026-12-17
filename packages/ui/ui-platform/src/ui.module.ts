import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleClass,
  ModuleContext,
  ModuleLifecycle,
} from "@efkit/core/contracts";
import { Module, serviceKey } from "@efkit/core";
import { createToken, DIContainer, OperationScope } from "@efkit/core/contracts";
import { EventBus } from "@efkit/events";
import { UseHttp } from "@efkit/http";
import type { UiModuleOptions, UiPlatformContract } from "./types/ui.js";
import { createUiServer } from "./services/render-page.js";
import { UiActionsHandler } from "./services/ui-actions-handler.js";
import { UiPayloadHandler } from "./services/ui-payload-handler.js";
import { readPlan } from "./services/ui-plan.js";
import { UiPlatform } from "./services/ui-platform.js";
import { UiServer } from "./services/ui-server.js";

/**
 * Builds the serving side of the pages every module's `@UseUi` mounts, through the application's
 * renderer, and serves the payload and action routes once. Global, so every module's
 * handlers read `UiServer` and every `@UseUi` is one registration of this module.
 */
@Module({ visibility: "global" })
@UseHttp({ handlers: [UiPayloadHandler, UiActionsHandler] })
export class UiModule implements ModuleLifecycle<UiModuleOptions> {
  static configure(options: UiModuleOptions): ConfiguredModule<typeof UiModule, UiModuleOptions> {
    return { module: UiModule, options };
  }

  onStartupInit(module: ModuleContext<UiModuleOptions>, app: ApplicationHookContext) {
    const uses = module.uses.filter((use) => use.options !== undefined);
    const plan = readPlan(uses, app.metadata);
    // Each mounting module's own container view, built in that module's scope.
    const views = uses.map((use, index) => {
      const token = createToken<DIContainer>(`ui:view:${index}`);
      module.useLayer(
        {
          token,
          *use() {
            return yield* serviceKey(DIContainer);
          },
        },
        use,
      );
      return { owner: use.owner as ModuleClass, token };
    });
    module.useLayer({
      token: UiServer,
      *use() {
        const renderer: UiPlatformContract = yield* serviceKey(UiPlatform);
        const operations = yield* serviceKey(OperationScope);
        const bus = yield* serviceKey(EventBus);
        const containers = new Map<ModuleClass, DIContainer>();
        for (const { owner, token } of views) {
          containers.set(owner, yield* serviceKey(token));
        }
        return createUiServer(plan, containers, bus, renderer, operations);
      },
    });
  }
}
