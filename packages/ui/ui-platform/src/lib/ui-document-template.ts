import type { UiStreamTemplate } from "../types/ui.js";
import { uiPayloadScript } from "./ui-payload-script.js";
import { uiRootId } from "./ui-root-id.js";

/** The same document as a template for a streamed render, around the head and body the runtime writes. */
export function uiDocumentTemplate(payload: unknown): UiStreamTemplate {
  return {
    before: "<!doctype html><html><head>",
    between: `${uiPayloadScript(payload)}</head><body><div id="${uiRootId}">`,
    after: "</div></body></html>",
  };
}
