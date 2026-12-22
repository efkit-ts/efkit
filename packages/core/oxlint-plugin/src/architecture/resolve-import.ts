import { createPathsMatcher, getTsconfig } from "get-tsconfig";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { compilePattern } from "./compile-pattern.js";

function existing(path: string): string | undefined {
  const extensions = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".jsx", ".mjs", ".cjs"];
  const typescript = path.replace(/\.(?:js|jsx|mjs|cjs)$/, (extension) => {
    if (extension === ".mjs") {
      return ".mts";
    }
    if (extension === ".cjs") {
      return ".cts";
    }
    if (extension === ".jsx") {
      return ".tsx";
    }
    return ".ts";
  });
  return [
    typescript,
    path,
    ...extensions.map((extension) => path + extension),
    ...extensions.map((extension) => join(path, `index${extension}`)),
  ].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

function canonical(path: string): string {
  let ancestor = path;
  while (!existsSync(ancestor)) {
    const parent = dirname(ancestor);
    if (parent === ancestor) {
      return path;
    }
    ancestor = parent;
  }
  return resolve(realpathSync(ancestor), relative(ancestor, path));
}

function isPublicExport(manifest: object, specifier: string): boolean {
  const name: unknown = Reflect.get(manifest, "name");
  if (typeof name !== "string" || (specifier !== name && !specifier.startsWith(`${name}/`))) {
    return false;
  }
  const exports: unknown = Reflect.get(manifest, "exports");
  const key = specifier === name ? "." : `.${specifier.slice(name.length)}`;
  if (exports === undefined) {
    return true;
  }
  if (!exports || typeof exports !== "object") {
    return key === "." && typeof exports === "string";
  }
  const keys = Object.keys(exports);
  if (!keys.some((entry) => entry.startsWith("."))) {
    return key === ".";
  }
  if (Object.hasOwn(exports, key)) {
    return Reflect.get(exports, key) !== null;
  }
  return keys.some(
    (entry) => compilePattern(entry).match(key) && Reflect.get(exports, entry) !== null,
  );
}

function publicPackage(target: string, specifier: string): boolean {
  let directory = dirname(target);
  while (true) {
    const path = join(directory, "package.json");
    if (existsSync(path)) {
      const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
      if (!manifest || typeof manifest !== "object") {
        throw new Error(`Invalid package manifest: ${path}`);
      }
      return isPublicExport(manifest, specifier);
    }
    const parent = dirname(directory);
    if (parent === directory) {
      return false;
    }
    directory = parent;
  }
}

export function resolveImport(filename: string, root: string) {
  const tsconfig = getTsconfig(filename, "tsconfig.json", undefined, true);
  const matchPaths = tsconfig ? createPathsMatcher(tsconfig) : undefined;
  const realRoot = canonical(root);
  return (specifier: string) => {
    if (specifier.startsWith("node:")) {
      return { kind: "external" as const, specifier };
    }
    // Vite's import suffixes (`?url`, `?raw`) name a transform of the file, not another module.
    const asked = specifier.indexOf("?");
    const path = asked < 0 ? specifier : specifier.slice(0, asked);
    const direct = path.startsWith(".") || isAbsolute(path);
    const candidates = direct ? [resolve(dirname(filename), path)] : (matchPaths?.(path) ?? []);
    const resolved = candidates.flatMap((candidate) => {
      const found = existing(candidate);
      let target: string | undefined;
      if (found) {
        target = realpathSync(found);
      } else if (direct) {
        target = canonical(candidate);
      }
      return target ? [target] : [];
    });
    const targets = resolved.map((target) => relative(realRoot, target).replaceAll("\\", "/"));
    // Workspace mappings to public sibling exports remain package imports.
    if (
      !direct &&
      resolved.length &&
      resolved.every(
        (target, index) => targets[index]?.startsWith("../") && publicPackage(target, specifier),
      )
    ) {
      return { kind: "external" as const, specifier };
    }
    if (targets.length) {
      return { kind: "local" as const, targets };
    }
    if (specifier.startsWith("#") || isAbsolute(specifier)) {
      return { kind: "unresolved" as const, specifier };
    }
    return {
      kind: "external" as const,
      specifier: isBuiltin(specifier) ? `node:${specifier}` : specifier,
    };
  };
}
