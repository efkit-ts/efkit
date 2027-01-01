import type { PageHead, UiStreamTemplate } from "../types/ui.js";
import { uiAssets } from "./ui-assets.js";
import { uiHeadTags } from "./ui-head-tags.js";
import { uiHtmlOpen } from "./ui-html-open.js";
import { uiPayloadScript } from "./ui-payload-script.js";
import { rootId } from "./ui-root-id.js";

const after = "</div></body></html>";
let cachedAssets: string | undefined;
let cachedLang: string | undefined;
let before = "";

/**
 * The same document as a template for a streamed render, around the head and body the runtime
 * writes: the browser's files open the head, so the styles the runtime writes come after them.
 */
export function uiDocumentTemplate(
  payload: unknown,
  lang?: string,
  head?: PageHead,
): UiStreamTemplate {
  const payloadScript = uiHeadTags(head) + uiPayloadScript(payload);
  const assets = uiAssets.tags();
  if (assets !== cachedAssets || lang !== cachedLang) {
    cachedAssets = assets;
    cachedLang = lang;
    before = `<!doctype html>${uiHtmlOpen(lang)}<head>${assets}`;
  }
  return {
    before,
    between: `${payloadScript}</head><body><div id="${rootId}">`,
    after,
    payloadScript,
    assets,
  };
}
