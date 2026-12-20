import type { ConfiguredModule, LazyOptions, Token } from "@efkit/core";
import type {
  ApplicationHookContext,
  ModuleContext,
  ModuleLifecycle,
  ModuleUse,
} from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import { EventBus, EventModule } from "@efkit/events";
import type { HandlerPlan } from "./services/plan-handlers.js";
import type { UseChangeTrackerOptions } from "./types/events.js";
import { ChangeTrackerService } from "./services/change-tracker.js";
import { planHandlers } from "./services/plan-handlers.js";

interface TrackerGroup {
  readonly plans: HandlerPlan[];
  readonly uses: ModuleUse<UseChangeTrackerOptions>[];
}

/**
 * Builds one tracker from every registration that names no `tracker` token, the
 * application's `ChangeTrackerService`, and one per named token, bound in the
 * scope of the module that named it. Each tracker notifies its own handlers.
 * The module is global: once registered, the application's tracker can be
 * resolved from any module, and tracking needs no handlers.
 */
@Module({ deps: [EventModule], visibility: "global" })
export class ChangeTrackerModule implements ModuleLifecycle<UseChangeTrackerOptions> {
  readonly #trackers: ChangeTrackerService[] = [];

  static configure(
    options: LazyOptions<UseChangeTrackerOptions>,
  ): ConfiguredModule<typeof ChangeTrackerModule, UseChangeTrackerOptions> {
    return { module: ChangeTrackerModule, options };
  }

  onStartupInit(module: ModuleContext<UseChangeTrackerOptions>, app: ApplicationHookContext) {
    const shared: TrackerGroup = { plans: [], uses: [] };
    const groups = new Map<Token<ChangeTrackerService>, TrackerGroup>();
    for (const use of module.uses) {
      const { tracker } = use.options ?? {};
      let group = shared;
      if (tracker !== undefined) {
        group = groups.get(tracker) ?? { plans: [], uses: [] };
        groups.set(tracker, group);
      }
      group.plans.push(...planHandlers(use.owner, use.options?.handlers ?? [], app.metadata));
      group.uses.push(use);
    }
    // The bus needs every handler instance, so each tracker receives it in start.
    this.#bind(module, ChangeTrackerService, shared);
    for (const [token, group] of groups) {
      this.#bind(module, token, group);
    }
  }

  onStartupStart(module: ModuleContext<UseChangeTrackerOptions>) {
    const bus = module.get(EventBus);
    for (const tracker of this.#trackers) {
      tracker.connect(bus);
    }
  }

  #bind(
    module: ModuleContext<UseChangeTrackerOptions>,
    token: Token<ChangeTrackerService>,
    group: TrackerGroup,
  ) {
    const tracker = new ChangeTrackerService(group.plans);
    this.#trackers.push(tracker);
    if (token === ChangeTrackerService) {
      module.useLayer({ token, use: tracker });
    } else {
      // A named tracker serves the module that named it, so it lives in that module's scope.
      module.useLayer({ token, use: tracker }, group.uses[0]!);
    }
  }
}
