import { execFileSync } from "node:child_process";

export function taggedPackageManifest(root, name, tag) {
  const path =
    name === "@efkit/create" ? "apps/efkit/package.json" : `packages/${name.slice(7)}/package.json`;
  return JSON.parse(
    execFileSync("git", ["show", `refs/tags/${tag}:${path}`], { cwd: root, encoding: "utf8" }),
  );
}
