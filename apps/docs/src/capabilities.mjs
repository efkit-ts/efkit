import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// One entry per capability folder under `packages/`, in sidebar order. A folder's name is its
// page slug under `capabilities/`, so the sidebar, the pages and the folders cannot drift apart.
// `core`, `extensions` and `ui` are section folders, not capabilities.
const entries = [
  ["http", "HTTP"],
  ["websockets", "WebSockets"],
  ["rpc", "gRPC, tRPC and JSON-RPC"],
  ["graphql", "GraphQL"],
  ["messaging", "Messaging consumers"],
  ["schemas", "Schemas and validation"],
  ["file-storage", "File storage"],
  ["resilience", "Cache, retry, and rate limiting"],
  ["tasks", "Background tasks"],
  ["observability", "Logging and health"],
  ["cli", "CLI applications"],
];

const packages = fileURLToPath(new URL("../../../packages/", import.meta.url));
const pages = fileURLToPath(new URL("./content/docs/capabilities/", import.meta.url));
const folders = readdirSync(packages, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !["core", "extensions", "ui"].includes(entry.name))
  .map((entry) => entry.name);
const pagesOnDisk = readdirSync(pages)
  .filter((name) => /\.mdx?$/.test(name))
  .map((name) => name.replace(/\.mdx?$/, ""));
const problems = [
  ...folders
    .filter((folder) => !entries.some(([name]) => name === folder))
    .map((folder) => `Capability folder has no docs entry: packages/${folder}`),
  ...entries
    .filter(([name]) => !folders.includes(name))
    .map(([name]) => `Docs capability has no package folder: ${name}`),
  ...entries
    .filter(([name]) => !pagesOnDisk.includes(name))
    .map(([name]) => `Capability page is missing: capabilities/${name}.md or .mdx`),
  ...pagesOnDisk
    .filter((name) => !entries.some(([entry]) => entry === name))
    .map((name) => `Capability page has no docs entry: capabilities/${name} (.md or .mdx)`),
];
if (problems.length > 0) {
  throw new Error(problems.join("; "));
}

export const capabilities = entries.map(([name, label]) => ({
  label,
  link: `/capabilities/${name}/`,
}));
