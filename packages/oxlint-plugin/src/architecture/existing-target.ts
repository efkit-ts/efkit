import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Layout } from "../types/architecture.js";
import { locate } from "./locate.js";

export function existingTarget(filename: string, path: string, layout: Layout): string | undefined {
  const typescript = path.replace(/\.(?:mjs|cjs|js|jsx)$/, (extension) => {
    if (extension === ".mjs") {
      return ".mts";
    }
    if (extension === ".cjs") {
      return ".cts";
    }
    return extension === ".jsx" ? ".tsx" : ".ts";
  });
  const extensions = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".jsx", ".mjs", ".cjs"];
  const target = [
    typescript,
    path,
    ...extensions.map((extension) => path + extension),
    ...extensions.map((extension) => join(path, `index${extension}`)),
  ].find((candidate) => existsSync(candidate));
  if (!target) {
    return;
  }
  const source = locate(filename, layout);
  if (!source) {
    return target;
  }
  const root = join(source.root, "src");
  if (!existsSync(root)) {
    return target;
  }
  const realTarget = realpathSync(target);
  const relativeTarget = relative(realpathSync(root), realTarget);
  if (
    relativeTarget === ".." ||
    relativeTarget.startsWith(`..${sep}`) ||
    isAbsolute(relativeTarget)
  ) {
    return realTarget;
  }
  return resolve(root, relativeTarget);
}
