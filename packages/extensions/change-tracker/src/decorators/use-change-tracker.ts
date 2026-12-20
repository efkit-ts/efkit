import type { LazyOptions } from "@efkit/core";
import type { ModuleClass } from "@efkit/core/contracts";
import { UseModule } from "@efkit/core";
import { createDecorator, metadata } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import type { UseChangeTrackerOptions } from "../types/events.js";
import { ChangeTrackerModule } from "../change-tracker.module.js";
import { ChangeLifecycle } from "../events/change-lifecycle.js";
import { changeMetadata } from "../metadata/declarations.js";

const useChangeTracker = createDecorator<UseChangeTrackerOptions>({
  name: "UseChangeTracker",
  input: "options-first",
  check: ({ handlers, ...options }: UseChangeTrackerOptions): UseChangeTrackerOptions => {
    if (!Array.isArray(handlers) || handlers.some((handler) => typeof handler !== "function")) {
      throw new TypeError("UseChangeTracker requires an array of handler classes");
    }
    return { handlers, ...options };
  },
  decorate: (options) => {
    let owner: ModuleClass | undefined;
    return [
      (target: ModuleClass) => {
        owner = target;
      },
      UseModule(ChangeTrackerModule.configure(options), { shared: true }),
      UseModule(
        EventModule.configure(function* () {
          const resolved = yield* options;
          // The module's class may declare middleware for the handlers that join the application's tracker.
          const declared =
            owner === undefined || resolved.tracker !== undefined
              ? []
              : (metadata.get(changeMetadata.middleware, owner) ?? []);
          const middleware = [...(resolved.middleware ?? []), ...declared];
          return {
            ...resolved,
            lifecycle: ChangeLifecycle,
            ...(middleware.length === 0 ? {} : { middleware }),
          };
        }),
        { shared: true },
      ),
    ];
  },
});

/**
 * `@UseChangeTracker({ handlers, middleware?, errorHandlers?, tracker? })`
 * registers the module's change handlers through `EventModule`, under
 * `ChangeLifecycle`, and binds a tracker for the handlers it listed.
 *
 * @example
 * @Module()
 * @UseChangeTracker({ handlers: [EmailChanged] })
 * class UsersModule {}
 */
export function UseChangeTracker(options?: LazyOptions<UseChangeTrackerOptions>) {
  return useChangeTracker(options);
}
