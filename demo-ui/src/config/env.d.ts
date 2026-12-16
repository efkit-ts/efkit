declare module "*.tsrx";

declare module "*.css";

// An SVG file is its markup as a component: `<Logo />` renders it. Add `?url` for its address.
declare module "*.svg" {
  const Embedded: () => void;
  export default Embedded;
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
  export const files: { readonly root: string; readonly prefix: string } | undefined;
}
