import type { UiAssets } from "../types/ui.js";

let assets: UiAssets = { scripts: [], styles: [] };
let tagCache = "";

const escape = (url: string) => url.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/** The tags that load the browser's files: the stylesheets, then the scripts. Nothing without a build. */
function tags(): string {
  return tagCache;
}

/** What the build handed the server entry for the browser; the head of every document carries its tags. */
export const uiAssets = {
  set(built: UiAssets): void {
    assets = built;
    tagCache = [
      ...assets.styles.map((href) => `<link rel="stylesheet" href="${escape(href)}">`),
      ...assets.scripts.map((src) => `<script type="module" src="${escape(src)}"></script>`),
    ].join("");
  },
  tags,
};
