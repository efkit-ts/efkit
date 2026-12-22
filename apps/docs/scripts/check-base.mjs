// Verifies that a site built for a sub-path is self-consistent: every root-absolute `href`
// and `src` in the HTML carries the base, no inline script loads a top-level asset from the
// domain root, and every asset a page links to exists in the output. A site served from
// `/efkit/` that links `/_astro/app.css` loads no styles, so this fails the deploy instead.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { trimBase } from "../src/base-path.mjs";

const [directory, rawBase] = process.argv.slice(2);
const base = trimBase(rawBase);
if (!directory || !base) {
  console.error("usage: node scripts/check-base.mjs <dist> <base>");
  process.exit(2);
}

const html = [];
const walk = (current) => {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const path = join(current, entry.name);
    if (entry.isDirectory()) {
      walk(path);
    } else if (entry.name.endsWith(".html")) {
      html.push(path);
    }
  }
};
walk(directory);

const problems = new Map();
const report = (kind, file, value) => {
  const list = problems.get(kind) ?? [];
  list.push(`${file.slice(directory.length)}: ${value}`);
  problems.set(kind, list);
};

for (const file of html) {
  const source = readFileSync(file, "utf8");
  for (const [, , value] of source.matchAll(/\b(href|src)="(\/(?!\/)[^"]*)"/g)) {
    if (value !== base && !value.startsWith(`${base}/`)) {
      report("link without the base", file, value);
    } else if (extname(value.split(/[?#]/)[0]) && value.startsWith(`${base}/`)) {
      const asset = join(directory, value.slice(base.length).split(/[?#]/)[0]);
      if (!existsSync(asset)) {
        report("asset missing from the output", file, value);
      }
    }
  }
  for (const [, value] of source.matchAll(/["'](\/(?:_astro|pagefind)\/[^"']*)["']/g)) {
    report("script loads from the domain root", file, value);
  }
}

if (problems.size > 0) {
  for (const [kind, list] of problems) {
    console.error(`check-base: ${list.length} ${kind}`);
    for (const line of list.slice(0, 5)) {
      console.error(`  ${line}`);
    }
  }
  process.exit(1);
}
console.log(`check-base: ${html.length} pages are consistent under ${base}/`);
