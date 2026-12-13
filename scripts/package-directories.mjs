import { readdirSync, readFileSync } from "node:fs";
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
        const { name } = JSON.parse(
          readFileSync(join(packages, group.name, entry.name, "package.json"), "utf8"),
        );
        directories[name.slice("@efkit/".length)] = join(group.name, entry.name);
      }
    }
  }
  return Object.fromEntries(Object.entries(directories).sort(([a], [b]) => a.localeCompare(b)));
}
