import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Every package under `packages/<group>/<name>`, as `<name>`: `<group>/<name>`, in name order.
// Tools read the grouping from the manifests instead of repeating it.
export function packageDirectories(packages = "packages") {
  const directories = {};
  for (const group of readdirSync(packages, { withFileTypes: true })) {
    if (!group.isDirectory()) {
      continue;
    }
    for (const entry of readdirSync(join(packages, group.name), { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const directory = join(group.name, entry.name);
        const manifest = join(packages, directory, "package.json");
        if (!statSync(manifest, { throwIfNoEntry: false })) {
          continue;
        }
        const { name } = JSON.parse(readFileSync(manifest, "utf8"));
        directories[name.slice("@efkit/".length)] = directory;
      }
    }
  }
  return Object.fromEntries(Object.entries(directories).sort(([a], [b]) => a.localeCompare(b)));
}
