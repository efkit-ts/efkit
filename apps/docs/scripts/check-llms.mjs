import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { trimBase } from "../src/base-path.mjs";

const root = resolve("dist");
const base = trimBase(process.env.EFKIT_DOCS_BASE);
const read = (name) => readFile(join(root, name), "utf8");

const index = await read("llms.txt");
assert.match(index, /^# Efkit\n/, "llms.txt starts with the project's name");

// Every link names a file the build wrote, under the deployment's base path.
const links = [...index.matchAll(/\]\((https?:\/\/[^)]+)\)/g)].map((match) => new URL(match[1]));
const sets = links.filter((url) => url.hostname !== "github.com");
assert.ok(sets.length >= 9, "llms.txt links the abridged, the full and each documentation set");
for (const url of sets) {
  assert.ok(url.pathname.startsWith(`${base}/`), `${url.href} is under the base path`);
  const file = url.pathname.slice(base.length + 1);
  assert.ok(existsSync(join(root, file)), `${url.href} was not built`);
}

// The abridged file is the way in; the full file has every guide but not the generated API pages.
const small = await read("llms-small.txt");
const full = await read("llms-full.txt");
assert.ok(small.length < 100_000, `llms-small.txt is ${small.length} characters`);
assert.ok(full.length < 1_000_000, `llms-full.txt is ${full.length} characters`);
assert.ok(small.length < full.length / 2, "llms-small.txt is much smaller than llms-full.txt");
for (const text of [small, full]) {
  assert.ok(text.includes("What is Efkit?"), "the introduction is included");
  assert.ok(!text.includes("# @efkit/"), "the generated API reference is not included");
}
assert.ok(full.includes("Efkit UI"), "the UI guide is in the full file");

console.log("Verified llms.txt links, and the sizes and contents of the llms files.");
