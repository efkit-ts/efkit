import { mkdirSync, writeFileSync } from "node:fs";
import { referencePackages } from "../src/reference-packages.mjs";

const groups = new Map();
for (const { group, name, version, experimental, entrypoints } of referencePackages) {
  const links = entrypoints.map(({ label, href }) => `[${label}](${href})`);
  const label = experimental ? `\`${name}\` (experimental)` : `\`${name}\``;
  const rows = groups.get(group) ?? [];
  rows.push(`| ${label} | \`${version}\` | ${links.join(", ")} |`);
  groups.set(group, rows);
}
const tables = [...groups].map(
  ([group, rows]) =>
    `## ${group}\n\n| Package | Workspace version | Public entrypoints |\n| --- | --- | --- |\n${rows.join("\n")}`,
);

mkdirSync("src/content/docs/reference", { recursive: true });
writeFileSync(
  "src/content/docs/reference/packages.md",
  `---
title: Development package index
description: Package versions and declaration entrypoints in this workspace.
---

These are workspace versions, not published releases.

${tables.join("\n\n")}
`,
);
