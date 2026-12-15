import { readdirSync } from "node:fs";
import { join, sep } from "node:path";

const skipped = new Set(["node_modules", "dist"]);

/**
 * The files under `root` whose path from the root, written with a leading `/` as Vite writes it
 * (`/src/modules/users/pages/users.pages.ts`), the pattern matches; sorted, so the order of what
 * the application discovers does not depend on the file system.
 */
export function listSourceFiles(root: string, pattern: RegExp): string[] {
  const found: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      if (entry.name.startsWith(".") || skipped.has(entry.name)) {
        continue;
      }
      const path = `${directory}${entry.name}`;
      if (entry.isDirectory()) {
        walk(`${path}/`);
      } else {
        // A pattern with the `g` or `y` flag remembers where it stopped; each path starts afresh.
        pattern.lastIndex = 0;
        if (pattern.test(`/${path}`.split(sep).join("/"))) {
          found.push(`/${path}`);
        }
      }
    }
  };
  walk("");
  return found.sort();
}
