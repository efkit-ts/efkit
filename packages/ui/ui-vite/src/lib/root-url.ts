import { relative, sep } from "node:path";

/** A file's address as Vite writes it from its root: `/src/app.ts`, without a query. */
export const rootUrl = (root: string, file: string): string =>
  `/${relative(root, file.split("?")[0]!).split(sep).join("/")}`;
