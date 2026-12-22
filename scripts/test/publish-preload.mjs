import { appendFileSync, readFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const child = require("node:child_process");
const timers = require("node:timers/promises");
const registry = JSON.parse(readFileSync(process.env.MOCK_REGISTRY, "utf8"));
const plan = JSON.parse(
  readFileSync(path.join(process.env.RELEASE_OUTPUT, "publish-plan.json"), "utf8"),
);
const staleMs = Number(process.env.MOCK_STALE_MS);
const verificationStaleMs = Number(process.env.MOCK_VERIFICATION_STALE_MS ?? 0);
let elapsed = 0;
let staleRegistry;
let publishedAt = 0;
timers.setTimeout = async (ms) => {
  elapsed += ms;
};
const metadataFor = (name, staleWindow) =>
  staleRegistry && elapsed - publishedAt < staleWindow ? staleRegistry[name] : registry[name];
globalThis.fetch = async (input) => {
  const pathname = new URL(input).pathname;
  const tagsMatch = /^\/-\/package\/(.+)\/dist-tags$/.exec(pathname);
  if (tagsMatch) {
    const metadata = metadataFor(decodeURIComponent(tagsMatch[1]), verificationStaleMs);
    return metadata
      ? new Response(JSON.stringify(metadata["dist-tags"]), { status: 200 })
      : new Response(null, { status: 404 });
  }
  const segments = pathname.slice(1).split("/");
  const name = decodeURIComponent(segments[0]);
  if (segments.length === 2) {
    const version = decodeURIComponent(segments[1]);
    const metadata = metadataFor(name, verificationStaleMs);
    const manifest = metadata?.versions?.[version];
    return manifest
      ? new Response(JSON.stringify({ name, version, ...manifest }), { status: 200 })
      : new Response(null, { status: 404 });
  }
  const metadata = metadataFor(name, staleMs);
  return metadata
    ? new Response(JSON.stringify(metadata), { status: 200 })
    : new Response(null, { status: 404 });
};
child.execFileSync = (command, args) => {
  appendFileSync(process.env.MOCK_COMMANDS, `${JSON.stringify([command, ...args])}\n`);
  if (command === "npm" && args[0] === "publish") {
    staleRegistry = structuredClone(registry);
    publishedAt = elapsed;
    const entry = plan.plan.flat().find((item) => item.tarball.path === path.basename(args[1]));
    const metadata = (registry[entry.name] ??= { versions: {}, "dist-tags": {} });
    metadata.versions[entry.version] = { dist: { integrity: entry.tarball.integrity } };
    metadata["dist-tags"][entry.tag] = entry.version;
  } else if (command === "npm" && args[0] === "dist-tag") {
    const value = args[2];
    const separator = value.lastIndexOf("@");
    registry[value.slice(0, separator)]["dist-tags"][args[3]] = value.slice(separator + 1);
  }
  return Buffer.alloc(0);
};
syncBuiltinESMExports();
