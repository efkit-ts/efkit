import type { UiStreamTemplate } from "../types/ui.js";
import { uiAssets } from "./ui-assets.js";
import { uiPayloadScript } from "./ui-payload-script.js";
import { rootId } from "./ui-root-id.js";

/**
 * The same document as a template for a streamed render, around the head and body the runtime
 * writes: the browser's files open the head, so the styles the runtime writes come after them.
 */
export function uiDocumentTemplate(payload: unknown): UiStreamTemplate {
  const payloadScript = uiPayloadScript(payload);
  const assets = uiAssets.tags();
  return {
    before: `<!doctype html><html><head>${assets}`,
    between: `${payloadScript}</head><body><div id="${rootId}">`,
    after: "</div></body></html>",
    payloadScript,
    assets,
  };
}
