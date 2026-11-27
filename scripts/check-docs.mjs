import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

const files = [
  "docs/ARCHITECTURE.md",
  "docs/PACKAGES.md",
  "docs/AGENT-GUIDE.md",
  "docs/ROADMAP.md",
  "README.md",
  "AGENTS.md",
];

const rootFiles = new Set([
  "AGENTS.md",
  "README.md",
  "package.json",
  "tsconfig.json",
  "tsdown.config.ts",
  "vitest.config.ts",
  "oxlint.config.ts",
  "pnpm-workspace.yaml",
  "skills-lock.json",
  "performance-philosophy.md",
]);

const linkPattern = /\[[^\]]*\]\(([^)]+)\)/g;
const codePattern = /`([^`]+)`/g;

const errors = [];

function repoPath(baseDir, target) {
  const withoutAnchor = target.split("#")[0];
  if (withoutAnchor === "") {
    return null;
  }
  return relative(root, resolve(root, baseDir, withoutAnchor));
}

function checkFile(ref, path) {
  if (!existsSync(join(root, path))) {
    errors.push(`${ref}: missing ${path}`);
  }
}

function isCodePath(token) {
  if (token.includes("<") || token.includes(">")) {
    return false;
  }
  if (token.startsWith("node_modules/")) {
    return false;
  }
  if (rootFiles.has(token)) {
    return true;
  }
  if (!/^(packages|apps|docs|scripts|\.agents|\.vscode)\//.test(token)) {
    return false;
  }
  return true;
}

for (const file of files) {
  const content = readFileSync(join(root, file), "utf8");
  const baseDir = dirname(file);

  for (const match of content.matchAll(linkPattern)) {
    const target = match[1];
    if (/^(https?:|mailto:)/.test(target)) {
      continue;
    }
    const path = repoPath(baseDir, target);
    if (path === null) {
      continue;
    }
    checkFile(`${file} link ${target}`, path);
  }

  for (const match of content.matchAll(codePattern)) {
    const token = match[1];
    if (!isCodePath(token)) {
      continue;
    }
    checkFile(`${file} path \`${token}\``, token);
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}

console.log(`checked ${files.length} files, all links and paths resolve`);
