declare module "*.css";

// An SVG file, as an address the page links it by.
declare module "*.svg?url" {
  const path: string;
  export default path;
}

// Any other file an import names is the path the page links it by.
declare module "*.png" {
  const path: string;
  export default path;
}

declare module "*?url" {
  const path: string;
  export default path;
}

declare module "*?raw" {
  const text: string;
  export default text;
}

declare module "virtual:efkit/assets" {
  export const head: string;
  /** The browser's scripts, in order: what a layout that renders the document itself links. */
  export const scripts: readonly string[];
  /** The stylesheets, in order. */
  export const styles: readonly string[];
  export const files: { readonly root: string; readonly prefix: string } | undefined;
}
