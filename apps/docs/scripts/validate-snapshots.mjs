import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { valid as validVersion } from "semver";
import { taggedPackageManifest } from "./tagged-package-manifest.mjs";

function verifyTag(root, tag) {
  if (typeof tag !== "string" || !tag) {
    throw new Error("A source tag is required");
  }
  const ref = `refs/tags/${tag}`;
  const valid = spawnSync("git", ["check-ref-format", ref], { cwd: root }); // NOSONAR: developer toolchain, PATH is trusted
  if (valid.error) {
    throw valid.error;
  }
  if (valid.status !== 0) {
    throw new Error(`Invalid source tag: ${tag}`);
  }
  const resolved = spawnSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd: root }); // NOSONAR: developer toolchain, PATH is trusted
  if (resolved.error) {
    throw resolved.error;
  }
  if (resolved.status !== 0) {
    throw new Error(`Source tag does not exist: ${tag}`);
  }
}

function readArchive(root, slug, packageCount) {
  const directory = join(root, "apps/docs/src/content/docs", slug);
  const metadata = join(root, "apps/docs/src/content/versions", `${slug}.json`);
  const index = join(directory, "reference/packages.md");
  if (
    !existsSync(metadata) ||
    (!existsSync(join(directory, "index.md")) && !existsSync(join(directory, "index.mdx"))) ||
    !existsSync(index)
  ) {
    throw new Error(`${slug} is missing archived content or metadata`);
  }
  const matches = [
    ...readFileSync(index, "utf8").matchAll(
      /^\|\s*`(@efkit\/[a-z0-9-]+)`(?:\s*\(experimental\))?\s*\|\s*`([^`]+)`\s*\|([^|\n]*)\|/gm,
    ),
  ];
  const rows = new Map(
    matches.map((match) => [
      match[1],
      {
        version: match[2],
        entrypoints: [...match[3].matchAll(/\[([^[\]]+)\]\(([^()]+)\)/g)].map((link) => ({
          label: link[1],
          href: link[2],
        })),
      },
    ]),
  );
  if (rows.size !== packageCount || matches.length !== rows.size) {
    throw new Error(`${slug} package index does not match`);
  }
  return { directory, rows };
}

function taggedManifest(root, slug, name, record) {
  if (
    !/^@efkit\/[a-z0-9][a-z0-9-]*$/.test(name) ||
    !record ||
    typeof record !== "object" ||
    typeof record.version !== "string" ||
    validVersion(record.version) === null ||
    typeof record.integrity !== "string" ||
    !/^sha512-[A-Za-z0-9+/]{86}==$/.test(record.integrity) ||
    Buffer.from(record.integrity.slice(7), "base64").toString("base64") !==
      record.integrity.slice(7)
  ) {
    throw new Error(`${slug} contains an invalid package record: ${name}`);
  }
  verifyTag(root, record.sourceTag);
  return taggedPackageManifest(root, name, record.sourceTag);
}

function referenceOutput(slug, directory, name, entrypoint, link) {
  const url = new URL(link.href, "https://docs.invalid");
  const segments = url.pathname.split("/").filter(Boolean);
  const version = segments.findIndex(
    (segment, index) => segment === slug && segments[index + 1] === "api",
  );
  const output = segments[version + 2];
  const expected = name.slice(7) + entrypoint.label.slice(name.length).replaceAll("/", "--");
  if (
    url.origin !== "https://docs.invalid" ||
    version < 0 ||
    segments[version + 1] !== "api" ||
    output !== expected ||
    segments.length !== version + 3
  ) {
    throw new Error(`${slug} has no archived reference for ${entrypoint.label}`);
  }
  const reference = join(directory, "api", output);
  if (!existsSync(join(reference, "index.md")) && !existsSync(join(reference, "README.md"))) {
    throw new Error(`${slug} is missing the reference for ${entrypoint.label}`);
  }
  return output;
}

function validatePackage(root, slug, directory, name, record, row) {
  const manifest = taggedManifest(root, slug, name, record);
  if (
    manifest.name !== name ||
    manifest.version !== record.version ||
    row?.version !== record.version
  ) {
    throw new Error(`${slug} package version does not match its tag and index: ${name}`);
  }
  const declared =
    name === "@efkit/create"
      ? Object.keys(manifest.bin).map((label) => ({ label, reference: false }))
      : Object.entries(manifest.exports).map(([subpath, entry]) => ({
          label: `${name}${subpath === "." ? "" : subpath.slice(1)}`,
          reference: typeof entry === "object" && entry !== null && typeof entry.types === "string",
        }));
  if (
    row.entrypoints.length !== declared.length ||
    new Set(row.entrypoints.map((entrypoint) => entrypoint.label)).size !== declared.length ||
    declared.some((entrypoint) => !row.entrypoints.some((link) => link.label === entrypoint.label))
  ) {
    throw new Error(`${slug} package entrypoints do not match its tag: ${name}`);
  }
  for (const link of row.entrypoints) {
    const url = new URL(link.href, "https://docs.invalid");
    if (url.origin !== "https://docs.invalid" || !url.pathname.split("/").includes(slug)) {
      throw new Error(`${slug} package index links outside its snapshot: ${link.label}`);
    }
  }
  return declared
    .filter((entrypoint) => entrypoint.reference)
    .map((entrypoint) => {
      const link = row.entrypoints.find((candidate) => candidate.label === entrypoint.label);
      return referenceOutput(slug, directory, name, entrypoint, link);
    });
}

export function validateSnapshots(snapshots, root) {
  if (!Array.isArray(snapshots)) {
    throw new TypeError("Snapshots must be an array");
  }
  const slugs = new Set();
  for (const snapshot of snapshots) {
    if (
      !snapshot ||
      typeof snapshot !== "object" ||
      typeof snapshot.slug !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(snapshot.slug) ||
      snapshot.slug.includes("..") ||
      slugs.has(snapshot.slug)
    ) {
      throw new Error("Snapshot slugs must be unique, safe path segments");
    }
    slugs.add(snapshot.slug);
    if (snapshot.status !== "pending" && snapshot.status !== "stable") {
      throw new Error(`${snapshot.slug} requires a pending or stable status`);
    }
    verifyTag(root, snapshot.sourceTag);
    if (
      !snapshot.packages ||
      typeof snapshot.packages !== "object" ||
      Array.isArray(snapshot.packages)
    ) {
      throw new TypeError(`${snapshot.slug} requires package versions`);
    }
    const packages = Object.entries(snapshot.packages);
    if (packages.length === 0) {
      throw new Error(`${snapshot.slug} has no package versions`);
    }
    const { directory, rows } = readArchive(root, snapshot.slug, packages.length);
    const outputs = packages.flatMap(([name, record]) =>
      validatePackage(root, snapshot.slug, directory, name, record, rows.get(name)),
    );
    const references = new Set(outputs);
    if (references.size !== outputs.length) {
      throw new Error(`${snapshot.slug} contains colliding reference outputs`);
    }
    const api = join(directory, "api");
    const directories = existsSync(api)
      ? readdirSync(api, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
      : [];
    if (directories.some((name) => !references.has(name))) {
      throw new Error(`${snapshot.slug} contains references outside its package set`);
    }
  }
}
