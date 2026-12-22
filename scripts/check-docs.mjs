import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const indexFile = "docs/README.md";
const skillOwnedDirectory = "docs/agents";
const openingPattern =
  /^> For .+\. Kind: (rules|reference|guide|procedure|roadmap|decision log|index|glossary)\.$/;

// Root files a backticked path may name without a directory prefix.
const rootFiles = new Set([
  "AGENTS.md",
  "CONTRIBUTING.md",
  "GLOSSARY.md",
  "README.md",
  "package.json",
  "tsconfig.json",
  "tsdown.config.ts",
  "vitest.config.ts",
  "oxlint.config.ts",
  "pnpm-workspace.yaml",
]);

const linkPattern = /\[[^[\]]*\]\(([^)[]+)\)/g;
const codePattern = /`([^`]+)`/g;
const fencePattern = /^\s*(```|~~~)/;
const headingPattern = /^#{1,6}\s+(\S(?:.*\S)?)\s*$/;
const explicitIdPattern = /\b(?:id|name)="([^"]+)"/g;

const errors = [];
const proseCache = new Map();
const anchorCache = new Map();

function walk(directory, accept) {
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist") {
      continue;
    }
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...walk(path, accept));
    } else if (accept(entry.name)) {
      found.push(relative(root, path));
    }
  }
  return found;
}

// A repository path is exact: a link must use the file's real letter case,
// which a case-insensitive file system would otherwise accept silently.
function existsWithExactCase(path) {
  let current = root;
  for (const segment of path.split("/")) {
    if (segment === "") {
      continue;
    }
    if (!existsSync(join(current, segment))) {
      return false;
    }
    if (!readdirSync(current).includes(segment)) {
      return false;
    }
    current = join(current, segment);
  }
  return true;
}

// The text of a Markdown file without fenced code blocks.
function proseOf(file) {
  if (proseCache.has(file)) {
    return proseCache.get(file);
  }
  const lines = [];
  let fenced = false;
  for (const line of readFileSync(join(root, file), "utf8").split("\n")) {
    if (fencePattern.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced) {
      lines.push(line);
    }
  }
  const prose = lines.join("\n");
  proseCache.set(file, prose);
  return prose;
}

function slugify(text) {
  return text
    .replace(/\[([^[\]]*)\]\([^)[]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

function anchorsOf(file) {
  if (anchorCache.has(file)) {
    return anchorCache.get(file);
  }
  const found = new Set();
  const counts = new Map();
  for (const line of proseOf(file).split("\n")) {
    const heading = headingPattern.exec(line);
    if (heading) {
      const slug = slugify(heading[1]);
      const count = counts.get(slug) ?? 0;
      counts.set(slug, count + 1);
      found.add(count === 0 ? slug : `${slug}-${count}`);
    }
    for (const match of line.matchAll(explicitIdPattern)) {
      found.add(match[1]);
    }
  }
  anchorCache.set(file, found);
  return found;
}

function withoutTitle(target) {
  if (!target.endsWith('"')) {
    return target;
  }
  const open = target.lastIndexOf('"', target.length - 2);
  if (open <= 0) {
    return target;
  }
  let start = open;
  while (start > 0 && /\s/.test(target[start - 1])) {
    start--;
  }
  return start === open ? target : target.slice(0, start);
}

function resolveLink(file, target) {
  let clean;
  try {
    clean = decodeURIComponent(withoutTitle(target).replace(/^<|>$/g, ""));
  } catch {
    return null;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith("//")) {
    return null;
  }
  const [withoutAnchor, anchor] = clean.split("#");
  if (withoutAnchor === "") {
    return { path: file, anchor };
  }
  return {
    path: relative(root, resolve(root, dirname(file), withoutAnchor)),
    anchor,
  };
}

function isCodePath(token) {
  if (/[<>*]/.test(token) || token.startsWith("node_modules/")) {
    return false;
  }
  return (
    rootFiles.has(token) || /^(packages|apps|examples|docs|scripts|\.agents|\.vscode)\//.test(token)
  );
}

function checkLinks(file) {
  for (const match of proseOf(file).matchAll(linkPattern)) {
    const target = resolveLink(file, match[1]);
    if (target === null) {
      continue;
    }
    if (!existsWithExactCase(target.path)) {
      errors.push(`${file} link ${match[1]}: missing ${target.path}`);
      continue;
    }
    if (
      target.anchor &&
      target.path.endsWith(".md") &&
      !anchorsOf(target.path).has(target.anchor)
    ) {
      errors.push(`${file} link ${match[1]}: no heading "${target.anchor}" in ${target.path}`);
    }
  }
}

function checkCodePaths(file) {
  if (file.startsWith(`${skillOwnedDirectory}/`)) {
    return;
  }
  for (const match of proseOf(file).matchAll(codePattern)) {
    const token = match[1];
    if (isCodePath(token) && !existsWithExactCase(token)) {
      errors.push(`${file} path \`${token}\`: missing`);
    }
  }
}

function checkOpeningLine(file) {
  if (!file.startsWith("docs/") || dirname(file) !== "docs") {
    return;
  }
  const [title, , opening] = proseOf(file).split("\n");
  if (!/^# \S/.test(title ?? "") || !openingPattern.test(opening ?? "")) {
    errors.push(
      `${file}: line 1 must be the title and line 3 must read "> For <reader>. Kind: <kind>."`,
    );
  }
}

function checkFileName(file) {
  const name = file.slice(file.lastIndexOf("/") + 1);
  if (
    file.startsWith("docs/") &&
    name !== "README.md" &&
    !/^[a-z0-9]+(-[a-z0-9]+)*\.md$/.test(name)
  ) {
    errors.push(`${file}: a document under docs/ has a lowercase kebab-case name`);
  }
}

function checkIndex(files) {
  if (!files.includes(indexFile)) {
    errors.push(`${indexFile}: missing`);
    return;
  }
  const listed = new Set(
    proseOf(indexFile)
      .matchAll(linkPattern)
      .map((match) => resolveLink(indexFile, match[1]))
      .filter((target) => target !== null)
      .map((target) => target.path),
  );
  for (const file of files) {
    if (file.startsWith("docs/") && file !== indexFile && !listed.has(file)) {
      errors.push(`${indexFile}: ${file} is not listed`);
    }
  }
}

const files = [
  ...new Set([
    ...rootFiles,
    ...walk(root, (name) => name === "AGENTS.md"),
    ...walk(join(root, "docs"), (name) => name.endsWith(".md")),
  ]),
]
  .filter((file) => file.endsWith(".md") && existsSync(join(root, file)))
  .sort((a, b) => {
    if (a < b) {
      return -1;
    }
    if (a > b) {
      return 1;
    }
    return 0;
  });

for (const file of files) {
  checkLinks(file);
  checkCodePaths(file);
  checkOpeningLine(file);
  checkFileName(file);
}
checkIndex(files);

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}

console.log(`checked ${files.length} files: links, paths, opening lines and the index resolve`);
