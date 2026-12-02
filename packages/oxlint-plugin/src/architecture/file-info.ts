import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";

export function fileInfo(filename: string, configuredRoot = "src") {
  if (isAbsolute(configuredRoot) || configuredRoot.split(/[\\/]/).includes("..")) {
    throw new Error("Architecture root must be a relative directory within the package");
  }
  let directory = dirname(filename);
  let packageRoot: string | undefined;
  while (true) {
    if (existsSync(`${directory}/package.json`)) {
      packageRoot = directory;
      break;
    }
    const parent = dirname(directory);
    if (parent === directory) {
      break;
    }
    directory = parent;
  }
  const normalized = filename.replaceAll("\\", "/");
  const suffix = `/${configuredRoot.replaceAll("\\", "/").replace(/\/$/, "")}/`;
  let root: string | undefined;
  if (packageRoot) {
    root = resolve(packageRoot, configuredRoot);
  } else if (normalized.includes(suffix)) {
    root = normalized.slice(0, normalized.lastIndexOf(suffix) + suffix.length - 1);
  }
  if (!root) {
    return;
  }
  const path = relative(root, filename).replaceAll("\\", "/");
  if (path === ".." || path.startsWith("../") || isAbsolute(path)) {
    return;
  }
  let name: string | undefined;
  let dependencies: string[] | undefined;
  let devDependencies: string[] | undefined;
  if (packageRoot) {
    const manifest: unknown = JSON.parse(readFileSync(`${packageRoot}/package.json`, "utf8"));
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
      throw new Error(`Invalid package manifest: ${packageRoot}`);
    }
    const value: unknown = Reflect.get(manifest, "name");
    name = typeof value === "string" ? value : undefined;
    dependencies = ["dependencies", "peerDependencies", "optionalDependencies"].flatMap((key) => {
      const record: unknown = Reflect.get(manifest, key);
      return record && typeof record === "object" ? Object.keys(record) : [];
    });
    const development: unknown = Reflect.get(manifest, "devDependencies");
    devDependencies =
      development && typeof development === "object" ? Object.keys(development) : [];
  }
  return { root, path, name, dependencies, devDependencies };
}
