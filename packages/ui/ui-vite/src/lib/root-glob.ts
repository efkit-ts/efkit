import { posix, relative, sep } from "node:path";

/** The glob as an address from the root: relative to the file that holds it, from the root, or by an alias. */
export function rootGlob(
  glob: string,
  file: string,
  aliases: Record<string, string>,
  root: string,
): string {
  const alias = Object.keys(aliases).find((name) => glob.startsWith(`${name}/`));
  if (alias) {
    const folder = relative(root, aliases[alias]!).split(sep).join("/");
    return `/${posix.join(folder, glob.slice(alias.length + 1))}`;
  }
  return glob.startsWith("/") ? glob : posix.join(posix.dirname(file), glob);
}
