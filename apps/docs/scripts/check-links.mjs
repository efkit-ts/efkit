import { existsSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve("dist");
const origin = "https://docs.invalid";
const pages = new Map();

async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await collect(path);
    } else if (entry.name.endsWith(".html")) {
      pages.set(path, await readFile(path, "utf8"));
    }
  }
}

await collect(root);
const errors = [];
const stylesheets = new Map();
for (const [file, html] of pages) {
  const pagePath = relative(root, file).replace(/index\.html$/, "");
  const pageUrl = new URL(`/${pagePath}`, origin);
  const pageStylesheets = new Set();
  for (const match of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    const href = match[1].replaceAll("&amp;", "&");
    const target = new URL(href, pageUrl);
    if (target.origin !== origin || !["http:", "https:"].includes(target.protocol)) {
      continue;
    }
    const pathname = decodeURIComponent(target.pathname);
    let path = resolve(root, `.${pathname}`);
    if (!path.startsWith(`${root}/`) && path !== root) {
      errors.push(`${relative(root, file)}: ${href} escapes the output directory`);
      continue;
    }
    if (pathname.endsWith("/")) {
      path = join(path, "index.html");
    } else if (!path.endsWith(".html")) {
      path = join(path, "index.html");
    }
    const content = pages.get(path);
    if (content === undefined) {
      errors.push(`${relative(root, file)}: missing ${href}`);
      continue;
    }
    if (target.hash) {
      const anchor = decodeURIComponent(target.hash.slice(1));
      const ids = [...content.matchAll(/\bid="([^"]+)"/g)].map((item) => item[1]);
      if (!ids.includes(anchor)) {
        errors.push(`${relative(root, file)}: missing anchor ${href}`);
      }
    }
    for (const [tag] of html.matchAll(/<link\b[^>]*>/g)) {
      const rel = /\brel="([^"]+)"/.exec(tag)?.[1];
      const href = /\bhref="([^"]+)"/.exec(tag)?.[1];
      if (!rel?.split(/\s+/).includes("stylesheet") || !href) {
        continue;
      }
      const target = new URL(href.replaceAll("&amp;", "&"), pageUrl);
      if (target.origin !== origin || !["http:", "https:"].includes(target.protocol)) {
        continue;
      }
      const path = resolve(root, `.${decodeURIComponent(target.pathname)}`);
      if (pageStylesheets.has(path)) {
        continue;
      }
      pageStylesheets.add(path);
      if (!path.startsWith(`${root}/`)) {
        errors.push(`${relative(root, file)}: ${href} escapes the output directory`);
        continue;
      }
      if (!stylesheets.has(path)) {
        stylesheets.set(path, existsSync(path) && statSync(path).isFile());
      }
      if (!stylesheets.get(path)) {
        errors.push(`${relative(root, file)}: missing stylesheet ${href}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Checked links, anchors, and stylesheets in ${pages.size} built HTML pages.`);
}
