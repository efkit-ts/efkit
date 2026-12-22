import { spawnSync } from "node:child_process";

/** The file at `path` in `ref`, or nothing when the ref has none. */
function show(root, ref, path) {
  const result = spawnSync("git", ["show", `${ref}:${path}`], { cwd: root, encoding: "utf8" }); // NOSONAR: developer toolchain, PATH is trusted
  return result.status === 0 ? result.stdout : undefined;
}

/** The names a tree holds, or none when the ref has no such tree. */
function list(root, ref, path) {
  const result = spawnSync(
    "git", // NOSONAR: developer toolchain, PATH is trusted
    ["ls-tree", "--name-only", `${ref}:${path}`],
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  return result.status === 0 ? result.stdout.split("\n").filter(Boolean) : [];
}

function manifestOf(source, name) {
  if (source === undefined) {
    return undefined;
  }
  const manifest = JSON.parse(source);
  return manifest.name === name ? manifest : undefined;
}

/**
 * The manifest of `name` as the tag has it. A tag cut before the packages were grouped keeps the
 * flat `packages/<name>` layout; later the folder is `packages/<group>/<name>`, and a package may
 * carry a prefix its name does not (`@efkit/vite` is `packages/ui/ui-vite`), so the manifests
 * decide when the usual folders do not hold it.
 */
export function taggedPackageManifest(root, name, tag) {
  const ref = `refs/tags/${tag}`;
  if (name === "@efkit/create") {
    const source = show(root, ref, "apps/efkit/package.json");
    if (source === undefined) {
      throw new Error(`Package manifest is missing in ${ref}: apps/efkit/package.json`);
    }
    return JSON.parse(source);
  }
  const base = name.slice(7);
  const groups = list(root, ref, "packages");
  const usual = [`packages/${base}`, ...groups.map((group) => `packages/${group}/${base}`)];
  const everywhere = groups.flatMap((group) =>
    list(root, ref, `packages/${group}`).map((directory) => `packages/${group}/${directory}`),
  );
  for (const directory of [...usual, ...everywhere]) {
    const manifest = manifestOf(show(root, ref, `${directory}/package.json`), name);
    if (manifest) {
      return manifest;
    }
  }
  throw new Error(`Package manifest is missing in ${ref}: ${name}`);
}
