#!/usr/bin/env node
// Refreshes the tracker in docs/effect-adoption.md.
// Usage: node scripts/refresh-effect-adoption.mjs [--review | --check] [--unlikely]
// The unlikely section is regenerated only with --unlikely; otherwise it is left untouched.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { formatMarkdown } from "./format-markdown.mjs";
import { packageDirectories } from "./package-directories.mjs";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim(); // NOSONAR: developer toolchain, PATH is trusted
const documentPath = join(root, "docs/effect-adoption.md");
const blocks = {
  main: { start: "<!-- effect-api-table:start -->", end: "<!-- effect-api-table:end -->" },
  unlikely: {
    start: "<!-- effect-api-unlikely:start -->",
    end: "<!-- effect-api-unlikely:end -->",
  },
};
const unlikelyGroups = new Set([
  "effect/ai",
  "effect/chat",
  "effect/crypto",
  "effect/reactivity",
  "effect/sql",
  "effect/testing",
  "effect/ui",
]);
const site = "https://effect.website";
const packages = [
  { name: "effect", path: "effect" },
  { name: "@effect/platform-node", path: "platform-node" },
  { name: "@effect/openapi-generator", path: "openapi-generator" },
];
const useValues = new Set(["helpful", "unhelpful", "unsure"]);
const adoptValues = new Set(["in use", "planned", "approved", "rejected", "user-side", "—"]);
const actionTitles = {
  planned: "Planned",
  approved: "Approved",
  helpful: "Helpful, undecided",
  unsure: "Needs evaluation",
  rejected: "Rejected: revisit if needs change",
  settled: "No framework action",
};
const check = process.argv.includes("--check");
const review = process.argv.includes("--review");
const includeUnlikely = process.argv.includes("--unlikely");
const scratch = [];

function installedVersion(name) {
  const direct = join(root, "node_modules", name, "package.json");
  if (existsSync(direct)) {
    return JSON.parse(readFileSync(direct, "utf8")).version;
  }
  const store = join(root, "node_modules/.pnpm");
  const prefix = `${name.replace("/", "+")}@`;
  const versions = readdirSync(store)
    .filter((entry) => entry.startsWith(prefix))
    .map((entry) => entry.slice(prefix.length).split("_")[0]);
  return versions.sort().at(-1);
}

function sourceRoot(name, version) {
  const direct = join(root, "node_modules", name);
  if (existsSync(join(direct, "src")) && installedVersion(name) === version) {
    return join(direct, "src");
  }
  const store = join(root, "node_modules/.pnpm");
  const prefix = `${name.replace("/", "+")}@${version}`;
  const entry = readdirSync(store).find((item) => item === prefix || item.startsWith(`${prefix}_`));
  const stored = entry && join(store, entry, "node_modules", name, "src");
  if (stored && existsSync(stored)) {
    return stored;
  }
  const directory = mkdtempSync(join(tmpdir(), "effect-api-"));
  scratch.push(directory);
  const tarball = execFileSync(
    "npm", // NOSONAR: developer toolchain, PATH is trusted
    ["pack", `${name}@${version}`, "--silent"],
    {
      cwd: directory,
      encoding: "utf8",
    },
  ).trim();
  execFileSync("tar", ["-xzf", tarball], { cwd: directory }); // NOSONAR: developer toolchain, PATH is trusted
  return join(directory, "package/src");
}

async function indexModules(path) {
  const response = await fetch(`${site}/docs/v4/api/${path}`);
  if (!response.ok) {
    throw new Error(`Cannot fetch ${path} index: ${response.status}`);
  }
  const html = await response.text();
  const prefix = `/docs/v4/api/${path}/`;
  const found = new Set();
  for (const match of html.matchAll(/href="([^"#?]+)"/g)) {
    if (match[1].startsWith(prefix) && match[1].length > prefix.length) {
      found.add(match[1].slice(prefix.length));
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

function firstSentence(text) {
  let ticks = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "`") {
      ticks++;
    } else if (text[index] === "." && ticks % 2 === 0 && /\s/.test(text[index + 1] ?? " ")) {
      return text.slice(0, index + 1);
    }
  }
  return text;
}

function describe(source, module) {
  const file = [join(source, `${module}.ts`), join(source, module, "index.ts")].find(existsSync);
  if (!file) {
    return undefined;
  }
  const content = readFileSync(file, "utf8").replace(/^(?:\s*\/\/\/[^\n]*\n)+/, "");
  const comment = /^\s*\/\*\*([\s\S]*?)\*\//.exec(content)?.[1] ?? "";
  const lines = comment.split("\n").map((line) => line.replace(/^\s*\* ?/, ""));
  const tags = lines.findIndex((line) => line.startsWith("@"));
  const body = (tags === -1 ? lines : lines.slice(0, tags)).join("\n").trim();
  const unstable = /@stability\s+unstable/.test(comment);
  const paragraph =
    body
      .split(/\n\s*\n/)[0]
      ?.replace(/\s+/g, " ")
      .trim() ?? "";
  const text = firstSentence(paragraph) || "No module summary.";
  return `${text}${unstable ? " _(unstable)_" : ""}`;
}

function sourceFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (["node_modules", "dist", "generated"].includes(entry.name)) {
      continue;
    }
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...sourceFiles(path));
    } else if (/\.(m?ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      files.push(path);
    }
  }
  return files;
}

const space = /\s/;

function isSpace(character) {
  return character !== undefined && space.test(character);
}

function importedName(part) {
  const name = part.trim().replace(/^type\s+/, "");
  for (let index = 1; index < name.length - 2; index++) {
    if (
      name[index] === "a" &&
      name[index + 1] === "s" &&
      isSpace(name[index - 1]) &&
      isSpace(name[index + 2])
    ) {
      return name.slice(0, index).trimEnd();
    }
  }
  return name;
}

function importedNames(clause) {
  const open = clause.indexOf("{");
  const close = clause.lastIndexOf("}");
  if (open === -1 || close <= open) {
    return [];
  }
  return clause
    .slice(open + 1, close)
    .split(",")
    .map(importedName)
    .filter(Boolean);
}

function nextKeyword(source, from) {
  const imported = source.indexOf("import", from);
  const exported = source.indexOf("export", from);
  if (imported === -1) {
    return exported;
  }
  if (exported === -1) {
    return imported;
  }
  return Math.min(imported, exported);
}

function skipWhitespace(source, position) {
  while (position < source.length && isSpace(source[position])) {
    position++;
  }
  return position;
}

function closingQuote(source, start) {
  for (let index = start; index < source.length; index++) {
    if (source[index] === '"' || source[index] === "'") {
      return index;
    }
  }
  return -1;
}

function suffixAfter(source, start) {
  for (let index = start; index < source.length; index++) {
    if (!isSpace(source[index]) || (index > start && isSpace(source[index - 1]))) {
      continue;
    }
    const position = skipWhitespace(source, index);
    if (!source.startsWith("from", position)) {
      continue;
    }
    const after = skipWhitespace(source, position + 4);
    if (after === position + 4 || (source[after] !== '"' && source[after] !== "'")) {
      continue;
    }
    const end = closingQuote(source, after + 1);
    if (end <= after + 1) {
      continue;
    }
    return { clauseEnd: index, specifier: source.slice(after + 1, end), end: end + 1 };
  }
  return undefined;
}

function statementFrom(source, start) {
  const suffix = suffixAfter(source, start);
  if (suffix === undefined) {
    return undefined;
  }
  return {
    clause: source.slice(start, suffix.clauseEnd),
    specifier: suffix.specifier,
    end: suffix.end,
  };
}

function statementAt(source, keyword) {
  const whitespace = keyword + 6;
  const position = skipWhitespace(source, whitespace);
  if (position === whitespace) {
    return undefined;
  }
  if (source[position] === '"' || source[position] === "'") {
    const end = closingQuote(source, position + 1);
    if (end > position + 1) {
      return { clause: "", specifier: source.slice(position + 1, end), end: end + 1 };
    }
  }
  if (source.startsWith("type", position)) {
    const typeStart = position + 4;
    const typed = skipWhitespace(source, typeStart);
    if (typed > typeStart) {
      const match = statementFrom(source, typed);
      if (match !== undefined) {
        return match;
      }
    }
  }
  return statementFrom(source, position);
}

function statements(source) {
  const found = [];
  let index = 0;
  while (index < source.length) {
    const keyword = nextKeyword(source, index);
    if (keyword === -1) {
      break;
    }
    const statement = statementAt(source, keyword);
    if (statement === undefined) {
      index = keyword + 1;
    } else {
      found.push(statement);
      index = statement.end;
    }
  }
  return found;
}

function usage(known) {
  const used = new Map();
  const record = (key, file) => {
    if (!known.has(key)) {
      return;
    }
    const files = used.get(key) ?? new Set();
    files.add(relative(root, file));
    used.set(key, files);
  };
  const roots = [
    ...Object.values(packageDirectories(join(root, "packages")))
      .map((directory) => join(root, "packages", directory, "src"))
      .filter((source) => existsSync(source)),
    ...["apps", "examples"].flatMap((group) =>
      readdirSync(join(root, group), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(join(root, group, entry.name, "src")))
        .map((entry) => join(root, group, entry.name, "src")),
    ),
  ];
  for (const file of roots.flatMap(sourceFiles)) {
    for (const { clause, specifier } of statements(readFileSync(file, "utf8"))) {
      for (const { name, path } of packages) {
        if (specifier !== name && !specifier.startsWith(`${name}/`)) {
          continue;
        }
        const rest = specifier.slice(name.length + 1);
        if (rest && known.has(`${path}:${rest}`)) {
          record(`${path}:${rest}`, file);
          continue;
        }
        const suffix = rest ? `${rest}/` : "";
        for (const imported of importedNames(clause)) {
          record(`${path}:${suffix}${imported}`, file);
        }
      }
    }
  }
  return used;
}

function cell(value) {
  return value.replaceAll("|", String.raw`\|`).trim();
}

function parseRows(document) {
  const rows = new Map();
  const pattern = /^\| \[([^\]]+)\]\(([^)]+)\)\s*\|(.*)$/gm;
  for (const [, , url, rest] of document.matchAll(pattern)) {
    const cells = rest
      .split(/(?<!\\)\|/)
      .map((value) => value.trim())
      .filter((_, index, all) => index < all.length - 1);
    const [, supports, use, adopt] = cells;
    rows.set(url, { supports, use, adopt });
  }
  return rows;
}

function groupOf(path, module) {
  const segment = module.includes("/") ? module.split("/")[0] : "core";
  return path === "effect" ? `effect/${segment}` : `@effect/${path}`;
}

function actionGroup(use, adopt) {
  if (adopt === "—") {
    return use === "unhelpful" ? "settled" : use;
  }
  return adopt === "in use" || adopt === "user-side" ? "settled" : adopt;
}

function locate(document, { start, end }) {
  const from = document.indexOf(start);
  const to = document.indexOf(end);
  if (from === -1 || to === -1 || to < from) {
    throw new Error(`Missing ${start} / ${end} markers in ${relative(root, documentPath)}`);
  }
  return { from, to };
}

function renderBlock({ start }, groups, intro) {
  const header =
    "| Feature | Brief description | Supports | Use status | Adopt |\n| --- | --- | --- | --- | --- |";
  const sections = [...groups]
    .filter(([, rows]) => rows.length > 0)
    .map(([group, rows]) => `### ${group}\n\n${header}\n${rows.join("\n")}`);
  return `${start}\n\n${intro}\n\n${sections.join("\n\n")}\n\n`;
}

function writeReview(versions, entries, previous, used, removed) {
  const modules = entries.map(({ feature, url, description, key }) => ({
    feature,
    url,
    description,
    current: previous.get(url) ?? null,
    importedBy: [...(used.get(key) ?? [])].sort((a, b) => a.localeCompare(b)),
  }));
  const directory = mkdtempSync(join(tmpdir(), "effect-api-review-"));
  const file = join(directory, "modules.json");
  writeFileSync(file, `${JSON.stringify({ versions, modules, removed }, null, 2)}\n`);
  console.log(`Review evidence: ${file} (tracker unchanged)`);
}

async function main() {
  if (review && check) {
    throw new Error("--review and --check cannot be combined");
  }
  const document = readFileSync(documentPath, "utf8");
  const primary = locate(document, blocks.main);
  const low = locate(document, blocks.unlikely);
  if (low.from < primary.to) {
    throw new Error("The unlikely section must follow the main table");
  }
  const previous = new Map([
    ...parseRows(document.slice(primary.from, primary.to)),
    ...(includeUnlikely ? parseRows(document.slice(low.from, low.to)) : []),
  ]);
  const versions = {};
  const entries = [];
  let mainCount = 0;
  let lowCount = 0;
  const indexed = await Promise.all(
    packages.map(async ({ name, path }) => {
      const version =
        name === "@effect/openapi-generator" ? versions.effect : installedVersion(name);
      versions[path] = version;
      const source = sourceRoot(name, version);
      const found = [];
      let main = 0;
      let low = 0;
      for (const module of await indexModules(path)) {
        const description = describe(source, module);
        // The site indexes the newest release. A module the installed version does not have
        // cannot be adopted yet, and joins the table once the pin includes it.
        if (description === undefined) {
          continue;
        }
        const namespace = groupOf(path, module);
        const unlikely = unlikelyGroups.has(namespace);
        if (unlikely) {
          low++;
          if (!includeUnlikely) {
            continue;
          }
        } else {
          main++;
        }
        found.push({
          module,
          namespace,
          unlikely,
          key: `${path}:${module}`,
          feature: `${name}/${module}`,
          url: `${site}/docs/v4/api/${path}/${module}`,
          description,
        });
      }
      return { found, main, low };
    }),
  );
  for (const { found, main, low } of indexed) {
    entries.push(...found);
    mainCount += main;
    lowCount += low;
  }
  const used = usage(new Set(entries.map(({ key }) => key)));
  const urls = new Set(entries.map(({ url }) => url));
  const removed = [...previous.keys()].filter((url) => !urls.has(url));
  if (review) {
    writeReview(versions, entries, previous, used, removed);
    return;
  }

  const report = { added: [], removed, nowUsed: [], noLongerUsed: [], violations: [] };
  const groups = new Map(Object.values(actionTitles).map((title) => [title, []]));
  const lowGroups = new Map();
  for (const { module, namespace, unlikely, key, feature, url, description } of entries) {
    const old = previous.get(url);
    const { supports, use } = old ?? { supports: "—", use: "unsure" };
    let adopt = old ? old.adopt : "—";
    const files = used.get(key);
    if (!old) {
      report.added.push(key);
    }
    if (!useValues.has(use) || !adoptValues.has(adopt)) {
      report.violations.push(`${key}: invalid values "${use}" / "${adopt}"`);
      continue;
    }
    if (!unlikely && supports !== "—" && !/^(?:Framework|Applications): \S/.test(supports)) {
      report.violations.push(`${key}: Supports must name a Framework or Applications purpose`);
      continue;
    }
    // Settled without Efkit work: authors reach the module through existing APIs, or it runs behind a module Efkit imports.
    const settled = /^(?:Applications: |Framework: Runs behind )\S/.test(supports);
    if (adopt === "user-side" && (use !== "helpful" || !settled)) {
      report.violations.push(
        `${key}: user-side requires a helpful Applications purpose, or Framework: Runs behind a module Efkit imports`,
      );
      continue;
    }
    if (files && (adopt === "rejected" || use === "unhelpful")) {
      report.violations.push(`${key}: marked ${adopt}/${use} but used in ${[...files][0]}`);
      continue;
    }
    if (files && adopt !== "in use") {
      report.nowUsed.push(key);
      adopt = "in use";
    } else if (!files && adopt === "in use") {
      report.noLongerUsed.push(key);
      adopt = "—";
    }
    const label = unlikely ? module : feature;
    const row = `| [${label}](${url}) | ${cell(description)} | ${cell(supports)} | ${use} | ${adopt} |`;
    const group = unlikely ? namespace : actionTitles[actionGroup(use, adopt)];
    const target = unlikely ? lowGroups : groups;
    const rows = target.get(group) ?? [];
    rows.push(row);
    target.set(group, rows);
  }
  for (const [label, values] of Object.entries(report)) {
    if (values.length) {
      console.log(`${label} (${values.length}):\n  ${values.join("\n  ")}`);
    }
  }
  if (report.violations.length) {
    process.exitCode = 1;
    return;
  }

  const stamp = Object.entries(versions)
    .map(([path, version]) => {
      const name = path === "effect" ? "effect" : `@effect/${path}`;
      return `${name} ${version}`;
    })
    .join(", ");
  const mainBlock = renderBlock(
    blocks.main,
    groups,
    `Generated from the API indexes and module sources for ${stamp}. ${mainCount} modules.`,
  );
  const head = `${document.slice(0, primary.from)}${mainBlock}${document.slice(primary.to, low.from)}`;
  const unlikelyIntro = `Generated for ${stamp}. ${lowCount} modules in ${[...unlikelyGroups].join(", ")}.`;
  const next = includeUnlikely
    ? formatMarkdown(
        `${head}${renderBlock(blocks.unlikely, lowGroups, unlikelyIntro)}${document.slice(low.to)}`,
      )
    : `${formatMarkdown(head)}\n${document.slice(low.from)}`;
  const scope = includeUnlikely ? "including the unlikely section" : "unlikely section untouched";
  console.log(`${mainCount} main + ${lowCount} unlikely modules (${scope}); ${stamp}.`);
  if (check) {
    if (next !== document) {
      console.log("The table is out of date.");
      process.exitCode = 1;
    }
    return;
  }
  writeFileSync(documentPath, next);
}

try {
  await main();
} finally {
  for (const directory of scratch) {
    rmSync(directory, { recursive: true, force: true });
  }
}
