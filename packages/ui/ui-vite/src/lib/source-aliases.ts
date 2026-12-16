import { dirname, resolve } from "node:path";

/** The folders of the source directory that an application imports by name rather than by `..`. */
const folders = ["modules", "assets", "shared"] as const;

/**
 * `@modules`, `@assets` and `@shared`: the folders of the directory the root module is in, so a
 * file imports `@shared/components/button.tsrx` from anywhere instead of climbing out with `..`.
 * `app` is the root module's address from the Vite root (`/src/app.ts`).
 */
export function sourceAliases(root: string, app: string): Record<string, string> {
  const source = resolve(root, dirname(app).slice(1));
  return Object.fromEntries(folders.map((folder) => [`@${folder}`, resolve(source, folder)]));
}
