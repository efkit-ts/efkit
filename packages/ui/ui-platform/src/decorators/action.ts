import { SetMetadata } from "@efkit/core";
import type { ActionDefinition } from "../services/server-action.js";
import type { UiClass } from "../types/ui.js";
import { metadataTokens } from "../services/ui-metadata.js";

/**
 * Makes a handler the server side of an action: `handle()` runs, in the module that lists the
 * handler in `@UseUi`'s `actions`, with the input the browser sent, decoded by the definition's
 * Schema as `context.payload`.
 */
export function Action(definition: ActionDefinition): (target: UiClass) => void {
  if (!definition || typeof definition.name !== "string") {
    throw new TypeError("@Action takes an action defined with ServerAction.make");
  }
  return SetMetadata(metadataTokens.action, definition);
}
