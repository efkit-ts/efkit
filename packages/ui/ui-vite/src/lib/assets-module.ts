export interface Assets {
  readonly scripts: readonly string[];
  readonly styles: readonly string[];
  /** The built browser files, relative to the server build's directory; absent in development. */
  readonly clientDir?: string;
}

const escape = (url: string) => url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** The tags a layout's `<head>` carries: the stylesheets, then the browser's scripts. */
function headTags({ scripts, styles }: Assets): string {
  return [
    ...styles.map((href) => `<link rel="stylesheet" href="${escape(href)}">`),
    ...scripts.map((src) => `<script type="module" src="${escape(src)}"></script>`),
  ].join("");
}

/**
 * The source of `virtual:efkit/assets`: the tags a layout's `<head>` carries, the files they
 * name (for a runtime that renders the document itself and places them as components), and the
 * files to serve.
 */
export function assetsModule(assets: Assets): string {
  const { clientDir } = assets;
  const files =
    clientDir === undefined
      ? "undefined"
      : `{ root: fileURLToPath(new URL(${JSON.stringify(clientDir)}, import.meta.url)), prefix: "/" }`;
  return [
    ...(clientDir === undefined ? [] : [`import { fileURLToPath } from "node:url";`]),
    `export const head = ${JSON.stringify(headTags(assets))};`,
    `export const scripts = ${JSON.stringify(assets.scripts)};`,
    `export const styles = ${JSON.stringify(assets.styles)};`,
    `export const files = ${files};`,
  ].join("\n");
}
