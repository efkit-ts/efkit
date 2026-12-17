import type { UiStreamTemplate } from "../types/ui.js";
import { uiPayloadScript } from "./ui-payload-script.js";
import { rootId } from "./ui-root-id.js";

/** The same document as a template for a streamed render, around the head and body the runtime writes. */
export function uiDocumentTemplate(payload: unknown): UiStreamTemplate {
  const payloadScript = uiPayloadScript(payload);
  return {
    before: "<!doctype html><html><head>",
    between: `${payloadScript}</head><body><div id="${rootId}">`,
    after: "</div></body></html>",
    payloadScript,
  };
}
