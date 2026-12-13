import { execFileSync, spawnSync } from "node:child_process";

// A tag cut before the packages were grouped keeps the flat `packages/<name>` layout.
function show(root, ref, paths) {
  for (const path of paths) {
    const result = spawnSync("git", ["show", `${ref}:${path}`], { cwd: root, encoding: "utf8" });
    if (result.status === 0) {
      return result.stdout;
    }
  }
  throw new Error(`Package manifest is missing in ${ref}: ${paths.at(-1)}`);
}

export function taggedPackageManifest(root, name, tag) {
  const ref = `refs/tags/${tag}`;
  if (name === "@efkit/create") {
    return JSON.parse(show(root, ref, ["apps/efkit/package.json"]));
  }
  const base = name.slice(7);
  const groups = execFileSync("git", ["ls-tree", "--name-only", `${ref}:packages/`], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean)
    .map((group) => `packages/${group}/${base}/package.json`);
  return JSON.parse(show(root, ref, [`packages/${base}/package.json`, ...groups]));
}
