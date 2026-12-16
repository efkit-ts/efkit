import { readdirSync } from "node:fs";
import { join, sep } from "node:path";

/** Dependencies, build output and coverage. */
const skippedDirectories = new Set(["node_modules", "dist", "build", "out", "coverage"]);

/** Where tests keep their helpers, which no route is. */
const testDirectories = new Set(["test", "tests", "__tests__", "__mocks__"]);

/** Only code a bundler can import: a pattern that matches `secrets.json` or a key file finds nothing. */
const scripts = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];

/** Type declarations, tests and tool configuration (`vite.config.ts`) are not application modules. */
const skippedFiles = /\.(?:d|test|spec|config)\.[a-z]+$/;

interface ListOptions {
  readonly extensions?: readonly string[];
  readonly tests?: boolean;
}

/**
 * The application's module files under `root` whose path from the root, written with a leading `/`
 * as Vite writes it (`/src/modules/users/pages/users.pages.ts`), the pattern matches; sorted, so the
 * order of what the application discovers does not depend on the file system. Dot folders and files,
 * dependencies, build output, tests and configuration, and anything that is not a script, are never
 * listed, whatever the pattern says. `extensions` are the kinds of file that count as modules:
 * scripts, and a renderer's components when it asks for them. `tests` lets in the folders tests
 * live in, for what only registers the server's functions.
 */
export function listSourceFiles(
  root: string,
  pattern: RegExp,
  { extensions = scripts, tests = false }: ListOptions = {},
): string[] {
  const modules = new RegExp(`\\.(?:${extensions.join("|")})$`);
  const found: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      if (entry.name.startsWith(".")) {
        continue;
      }
      const path = `${directory}${entry.name}`;
      if (entry.isDirectory()) {
        if (!skippedDirectories.has(entry.name) && (tests || !testDirectories.has(entry.name))) {
          walk(`${path}/`);
        }
      } else if (modules.test(entry.name) && !skippedFiles.test(entry.name)) {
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
