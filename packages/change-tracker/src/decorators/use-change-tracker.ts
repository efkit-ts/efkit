import { UseModule } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import type { UseChangeTrackerOptions } from "../types/events.js";
import { ChangeTrackerModule } from "../change-tracker.module.js";
import { ChangeLifecycle } from "../events/change-lifecycle.js";

/**
 * `@UseChangeTracker({ handlers, middleware?, errorHandlers? })` registers the
 * module's change handlers through `EventModule`, under `ChangeLifecycle`, and
 * binds `ChangeTrackerService` to the module for the handlers it listed.
 *
 * @example
 * @Module()
 * @UseChangeTracker({ handlers: [EmailChanged] })
 * class UsersModule {}
 */
export const UseChangeTracker = createDecorator<UseChangeTrackerOptions>({
  name: "UseChangeTracker",
  input: "options-first",
  check: ({ handlers, ...options }: UseChangeTrackerOptions): UseChangeTrackerOptions => {
    if (!Array.isArray(handlers) || handlers.some((handler) => typeof handler !== "function")) {
      throw new TypeError("UseChangeTracker requires an array of handler classes");
    }
    return { handlers, ...options };
  },
  decorate: (options) => [
    UseModule(ChangeTrackerModule.configure(options)),
    UseModule(
      EventModule.configure(function* () {
        return { ...(yield* options), lifecycle: ChangeLifecycle };
      }),
      { shared: true },
    ),
  ],
});
