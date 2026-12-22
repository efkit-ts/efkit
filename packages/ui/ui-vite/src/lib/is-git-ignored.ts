import type { GitIgnore } from "./read-git-ignore.js";

/**
 * Whether git would ignore `path` (relative to the root, a directory ending in `/`): each
 * `.gitignore` on the way down judges the path from its own directory, as git does.
 */
export const isGitIgnored = (rules: readonly GitIgnore[], path: string): boolean =>
  rules.some(({ base, patterns }) => patterns.ignores(path.slice(base.length)));
