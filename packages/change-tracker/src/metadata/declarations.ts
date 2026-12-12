import { createToken } from "@efkit/core/contracts";
import type { ChangeEvent } from "../types/events.js";

/** What `@OnChange` and `@OnAllOf` declare on a handler class. */
export const changeMetadata = Object.freeze({
  events: createToken<readonly ChangeEvent<unknown>[]>("change-tracker:events"),
  allOf: createToken<readonly ChangeEvent<unknown>[]>("change-tracker:all-of"),
});
