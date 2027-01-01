import type { PageHead, UiDocument } from "../types/ui.js";
import { uiAssets } from "./ui-assets.js";
import { uiHeadTags } from "./ui-head-tags.js";
import { uiHtmlOpen } from "./ui-html-open.js";
import { uiPayloadScript } from "./ui-payload-script.js";
import { rootId } from "./ui-root-id.js";

/**
 * The HTML document around a render: the browser's files first, so the page's own styles come
 * after the global stylesheet as they do in the browser, then the head, the page's `head`, the
 * payload and the page.
 */
export function uiDocument(
  document: UiDocument,
  payload: unknown,
  lang?: string,
  head?: PageHead,
): string {
  return `<!doctype html>${uiHtmlOpen(lang)}<head>${uiAssets.tags()}${document.head}${uiHeadTags(head)}${uiPayloadScript(payload)}</head><body><div id="${rootId}">${document.body}</div></body></html>`;
}
