import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

async function files(directory, prefix = "") {
  const result = new Map();
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      for (const [nested, content] of await files(path, name)) {
        result.set(nested, content);
      }
    } else if (entry.isFile()) {
      result.set(name, await readFile(path));
    } else {
      throw new Error(`Unexpected non-file in site output: ${name}`);
    }
  }
  return result;
}

export async function verifyPromotionOutput(baseline, promoted, slug) {
  const before = await files(baseline);
  const after = await files(promoted);
  if (before.size !== after.size || [...before.keys()].some((path) => !after.has(path))) {
    const missing = [...before.keys()].filter((path) => !after.has(path));
    const added = [...after.keys()].filter((path) => !before.has(path));
    throw new Error(
      `Promotion changed the site output file set: missing ${missing.join(", ") || "none"}; added ${added.join(", ") || "none"}`,
    );
  }
  let relabeled = 0;
  for (const [path, original] of before) {
    const result = after.get(path);
    if (!path.startsWith(`${slug}/`) || !path.endsWith(".html")) {
      if (!original.equals(result)) {
        throw new Error(`Promotion changed site output: ${path}`);
      }
      continue;
    }
    const source = original.toString("utf8");
    const expected = source.replace(
      /(<div\b[^>]*class="[^"]*\bsnapshot-status\b[^"]*"[^>]*>)([\s\S]*?)(<\/div>)/g,
      (whole, open, content, close) => {
        const parts = content.split("Pending publication.");
        if (parts.length === 1) {
          return whole;
        }
        if (parts.length !== 2) {
          throw new Error(`Ambiguous pending label: ${path}`);
        }
        relabeled++;
        return `${open}${parts[0]}Published.${parts[1]}${close}`;
      },
    );
    if (result.toString("utf8") !== expected) {
      throw new Error(`Promotion changed snapshot content: ${path}`);
    }
  }
  if (relabeled === 0) {
    throw new Error(`No pending labels found for snapshot ${slug}`);
  }
}
