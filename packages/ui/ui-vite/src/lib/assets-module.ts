export interface Assets {
  readonly scripts: readonly string[];
  readonly styles: readonly string[];
  /** The built browser files, relative to the server build's directory; absent in development. */
  readonly clientDir?: string;
}

/**
 * The source of `virtual:efkit/assets`: the browser's scripts and stylesheets by address, and the
 * files to serve. An application reads `files`; the server entry is given the scripts and the
 * stylesheets by the registration `@efkit/vite` writes into `main`, and the platform puts their
 * tags into the head of every document.
 */
export function assetsModule(assets: Assets): string {
  const { clientDir } = assets;
  const files =
    clientDir === undefined
      ? "undefined"
      : `{ root: fileURLToPath(new URL(${JSON.stringify(clientDir)}, import.meta.url)), prefix: "/" }`;
  return [
    ...(clientDir === undefined ? [] : [`import { fileURLToPath } from "node:url";`]),
    `export const scripts = ${JSON.stringify(assets.scripts)};`,
    `export const styles = ${JSON.stringify(assets.styles)};`,
    `export const files = ${files};`,
  ].join("\n");
}
