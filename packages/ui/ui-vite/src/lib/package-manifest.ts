import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * What a package says about itself to `@efkit/vite`, in the `efkit` field of its `package.json`:
 * `browser` is `true` when the package runs in the browser as it is, or the subpath of its
 * browser entry (`"./client"`), which the browser build resolves its main entry to; `pure` names
 * the dependencies that have no effect when nothing uses them, so the browser build may drop them;
 * `handlers` names the package's decorators whose class has a `handle()` that only the server runs,
 * which the browser build removes; `server` names the package's decorators that only the server
 * needs (`UseLayer`), which the browser build removes with the imports only they used.
 */
interface EfkitManifest {
  readonly browser?: boolean | string;
  readonly pure?: readonly string[];
  readonly handlers?: readonly string[];
  readonly server?: readonly string[];
}

export interface PackageManifest {
  readonly name: string;
  readonly efkit: EfkitManifest;
}

const manifests = new Map<string, PackageManifest | null>();

/** The manifest of the package a file belongs to: the nearest `package.json` that names one. */
export function packageOf(file: string): PackageManifest | undefined {
  const walked: string[] = [];
  let directory = dirname(file);
  for (;;) {
    const known = manifests.get(directory);
    if (known !== undefined) {
      walked.forEach((visited) => manifests.set(visited, known));
      return known ?? undefined;
    }
    walked.push(directory);
    const path = join(directory, "package.json");
    if (existsSync(path)) {
      const { name, efkit } = JSON.parse(readFileSync(path, "utf8")) as {
        name?: string;
        efkit?: EfkitManifest;
      };
      if (typeof name === "string") {
        const found = { name, efkit: efkit ?? {} };
        walked.forEach((visited) => manifests.set(visited, found));
        return found;
      }
    }
    const parent = dirname(directory);
    if (parent === directory) {
      walked.forEach((visited) => manifests.set(visited, null));
      return undefined;
    }
    directory = parent;
  }
}
