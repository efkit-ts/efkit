import type { Schema } from "effect";
import { SetMetadata } from "@efkit/core";
import type { UiClass } from "../types/ui.js";
import { actionTag } from "../lib/action-tag.js";
import { metadataTokens } from "../services/ui-metadata.js";

/**
 * Records an action's class on its handler, as far as the browser needs it: a handler class
 * stays in the browser's module graph without its `handle()`, and without the event machinery.
 */
export function declareAction(message: Schema.Constraint): (target: UiClass) => void {
  actionTag(message);
  return SetMetadata(metadataTokens.action, message);
}
