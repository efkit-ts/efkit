import type { UiDocument } from "../types/ui.js";
import { uiPayloadId } from "./ui-payload-id.js";
import { uiRootId } from "./ui-root-id.js";

/** The HTML document around a render: the head, the payload, then the page inside its root. */
export function uiDocument(document: UiDocument, payload: unknown): string {
  const json = JSON.stringify(payload).replace(/</g, "\\u003c");
  return `<!doctype html><html><head>${document.head}<script id="${uiPayloadId}" type="application/json">${json}</script></head><body><div id="${uiRootId}">${document.body}</div></body></html>`;
}
