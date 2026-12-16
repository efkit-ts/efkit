import ignore, { type Ignore } from "ignore";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { outDirs } from "./out-dirs.js";

/** The patterns of one `.gitignore`, and the directory they apply under, relative to the root: `""` or `src/`. */
export interface GitIgnore {
  readonly base: string;
  readonly patterns: Ignore;
}

/**
 * What the project root ignores before its own `.gitignore` says anything, for a project that has
 * none or leaves these out: dependencies, the folder `vite build` writes to, and the usual output.
 */
const defaults = [
  "node_modules/",
  `${outDirs.client.split("/")[0]}/`,
  "build/",
  "out/",
  "coverage/",
  ".git/",
];

/**
 * The `.gitignore` in `directory` (relative to `root`, with a trailing `/` or empty). The root's is
 * always there, with the defaults first; another folder's is there only if the folder has one.
 */
export function readGitIgnore(root: string, directory: string): GitIgnore | undefined {
  const file = join(root, directory, ".gitignore");
  const own = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  if (directory === "") {
    return {
      base: "",
      patterns: ignore()
        .add(defaults)
        .add(own ?? ""),
    };
  }
  return own === undefined ? undefined : { base: directory, patterns: ignore().add(own) };
}
