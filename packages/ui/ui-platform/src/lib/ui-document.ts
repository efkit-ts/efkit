import type { UiDocument } from "../types/ui.js";
import { uiAssets } from "./ui-assets.js";
import { uiPayloadScript } from "./ui-payload-script.js";
import { rootId } from "./ui-root-id.js";

/**
 * The HTML document around a render: the browser's files first, so the page's own styles come
 * after the global stylesheet as they do in the browser, then the head, the payload and the page.
 */
export function uiDocument(document: UiDocument, payload: unknown): string {
  return `<!doctype html><html><head>${uiAssets.tags()}${document.head}${uiPayloadScript(payload)}</head><body><div id="${rootId}">${document.body}</div></body></html>`;
}
