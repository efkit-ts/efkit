import type { MiddlewareEntry } from "@efkit/events";
import { createToken } from "@efkit/core/contracts";
import type { ChangeEvent } from "../types/events.js";

/** What the decorators declare on a handler class and on the module that registers it. */
export const changeMetadata = Object.freeze({
  /** The events a handler subscribes to, as `@OnChange` stacked them. */
  events: createToken<readonly ChangeEvent<unknown>[]>("change-tracker:events"),
  /** The events an `@OnAllOf` handler needs together. */
  allOf: createToken<readonly ChangeEvent<unknown>[]>("change-tracker:all-of"),
  /** The middleware `@UseChangeMiddleware` declares for a module's change handlers. */
  middleware: createToken<readonly MiddlewareEntry[]>("change-tracker:middleware"),
});
