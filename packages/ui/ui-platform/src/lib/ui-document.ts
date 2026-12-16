import type { UiDocument } from "../types/ui.js";
import { uiPayloadScript } from "./ui-payload-script.js";
import { uiRootId } from "./ui-root-id.js";

/** The HTML document around a render: the head, the payload, then the page inside its root. */
export function uiDocument(document: UiDocument, payload: unknown): string {
  return `<!doctype html><html><head>${document.head}${uiPayloadScript(payload)}</head><body><div id="${uiRootId}">${document.body}</div></body></html>`;
}
