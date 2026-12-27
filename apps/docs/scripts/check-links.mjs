import { existsSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";
import { trimBase } from "../src/base-path.mjs";

const root = resolve("dist");
const origin = "https://docs.invalid";
const base = trimBase(process.env.EFKIT_DOCS_BASE);
if (base && !/^\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/.test(base)) {
  throw new Error("Invalid documentation base path");
}
async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const parts = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return collect(path);
      }
      if (entry.name.endsWith(".html")) {
        return [[path, await readFile(path, "utf8")]];
      }
      return [];
    }),
  );
  return parts.flat();
}

const pages = new Map(await collect(root));
const errors = [];
const stylesheets = new Map();
for (const [file, html] of pages) {
  const pagePath = relative(root, file).replace(/index\.html$/, "");
  const pageUrl = new URL(`${base}/${pagePath}`, origin);
  const pageStylesheets = new Set();
  // A code sample's markup is text: its `href="/"` is quoted in a string token, not a link.
  const markup = html.replace(/<pre\b[\s\S]*?<\/pre>/g, "");
  const localPath = (href, target) => {
    const pathname = decodeURIComponent(target.pathname);
    if (base && pathname !== base && !pathname.startsWith(`${base}/`)) {
      errors.push(`${relative(root, file)}: ${href} is outside ${base}`);
      return null;
    }
    return base ? pathname.slice(base.length) || "/" : pathname;
  };
  for (const [, raw] of markup.matchAll(/\b(?:href|src)="(\/(?!\/)[^"]*)"/g)) {
    const pathname = decodeURIComponent(raw.split(/[?#]/, 1)[0]);
    if (base && pathname !== base && !pathname.startsWith(`${base}/`)) {
      errors.push(`${relative(root, file)}: ${raw} is outside ${base}`);
      continue;
    }
    if (!extname(pathname)) {
      continue;
    }
    const asset = base ? pathname.slice(base.length) : pathname;
    const target = resolve(root, `.${asset}`);
    if (!target.startsWith(`${root}/`) || !existsSync(target) || !statSync(target).isFile()) {
      errors.push(`${relative(root, file)}: missing asset ${raw}`);
    }
  }
  if (base) {
    for (const [, value] of markup.matchAll(/["'](\/(?:_astro|pagefind)\/[^"']*)["']/g)) {
      errors.push(`${relative(root, file)}: script loads from the domain root: ${value}`);
    }
  }
  for (const match of markup.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    const href = match[1].replaceAll("&amp;", "&");
    const target = new URL(href, pageUrl);
    if (target.origin !== origin || !["http:", "https:"].includes(target.protocol)) {
      continue;
    }
    const pathname = localPath(href, target);
    if (pathname === null) {
      continue;
    }
    let path = resolve(root, `.${pathname}`);
    if (!path.startsWith(`${root}/`) && path !== root) {
      errors.push(`${relative(root, file)}: ${href} escapes the output directory`);
      continue;
    }
    // A plain-text file, such as `llms.txt`, is a link to a file, not to a page.
    if (pathname.endsWith(".txt")) {
      if (!existsSync(path) || !statSync(path).isFile()) {
        errors.push(`${relative(root, file)}: missing ${href}`);
      }
      continue;
    }
    if (pathname.endsWith("/") || !path.endsWith(".html")) {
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
  }
  for (const [tag] of markup.matchAll(/<link\b[^>]*>/g)) {
    const rel = /\brel="([^"]+)"/.exec(tag)?.[1];
    const href = /\bhref="([^"]+)"/.exec(tag)?.[1];
    if (!rel?.split(/\s+/).includes("stylesheet") || !href) {
      continue;
    }
    const target = new URL(href.replaceAll("&amp;", "&"), pageUrl);
    if (target.origin !== origin || !["http:", "https:"].includes(target.protocol)) {
      continue;
    }
    const pathname = localPath(href, target);
    if (pathname === null) {
      continue;
    }
    const path = resolve(root, `.${pathname}`);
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

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Checked links, anchors, and stylesheets in ${pages.size} built HTML pages.`);
}
