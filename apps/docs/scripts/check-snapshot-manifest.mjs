import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireReleaseReadiness } from "./require-release-readiness.mjs";
import { validateCheckout } from "./validate-checkout.mjs";
import { validatePromotion } from "./validate-promotion.mjs";
import { validateSnapshots } from "./validate-snapshots.mjs";
import { verifyPackedPackages } from "./verify-packed-packages.mjs";
import { verifyPublication } from "./verify-publication.mjs";

const root = await mkdtemp(join(tmpdir(), "efkit-docs-snapshots-"));
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
const coreExports = {
  ".": { types: "./dist/index.d.ts" },
  "./extension": { types: "./dist/extension.d.ts" },
};
const cacheExports = { ".": { types: "./dist/index.d.ts" } };

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", env, stdio: "pipe" }); // NOSONAR: developer toolchain, PATH is trusted
}

async function write(path, content) {
  await writeFile(join(root, path), content);
}

function commit(message) {
  git([
    "-c",
    "user.name=Efkit Test",
    "-c",
    "user.email=efkit-test@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--no-verify",
    "-qm",
    message,
    "-m",
    "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>",
  ]);
}

async function pack(name, version, options = {}) {
  const staging = join(root, "pack-staging", name.slice(7));
  const packageDir = join(staging, "package");
  const exports = options.exports ?? (name === "@efkit/core" ? coreExports : cacheExports);
  await rm(staging, { recursive: true, force: true });
  await mkdir(join(packageDir, "dist"), { recursive: true });
  await writeFile(
    join(packageDir, "package.json"),
    JSON.stringify({ name: options.manifestName ?? name, version, exports }),
  );
  await Promise.all(
    ["index.d.ts", "extension.d.ts"]
      .filter((filename) => filename !== options.omit)
      .map((filename) =>
        writeFile(join(packageDir, "dist", filename), "export declare const value: string;\n"),
      ),
  );
  const tarball = join(root, "packed", `efkit-${name.slice(7)}-${version}.tgz`);
  execFileSync("tar", ["-czf", tarball, "-C", staging, "package"], { stdio: "pipe" }); // NOSONAR: developer toolchain, PATH is trusted
  return `sha512-${createHash("sha512")
    .update(await readFile(tarball))
    .digest("base64")}`;
}

try {
  assert.doesNotThrow(() => requireReleaseReadiness([]));
  assert.throws(
    () => requireReleaseReadiness([{ slug: "candidate" }]),
    /release-set filtering and reference provenance/,
  );
  git(["init", "-q"]);
  await mkdir(join(root, "packages/core/core"), { recursive: true });
  await mkdir(join(root, "packages/resilience/cache"), { recursive: true });
  await write(
    "packages/core/core/package.json",
    JSON.stringify({ name: "@efkit/core", version: "1.0.0", exports: coreExports }),
  );
  git(["add", "packages/core/core/package.json"]);
  commit("test: foundation snapshot");
  git(["tag", "foundation-v1"]);
  await write(
    "packages/core/core/package.json",
    JSON.stringify({ name: "@efkit/core", version: "1.1.0", exports: coreExports }),
  );
  await write(
    "packages/resilience/cache/package.json",
    JSON.stringify({
      name: "@efkit/cache",
      version: "2.0.0",
      exports: cacheExports,
    }),
  );
  git(["add", "packages/core/core/package.json", "packages/resilience/cache/package.json"]);
  commit("test: independent release");
  git(["tag", "release-v2"]);
  validateCheckout(root, "release-v2");
  assert.throws(() => validateCheckout(root, "foundation-v1"), /does not match/);
  const pending = {
    slug: "candidate",
    status: "pending",
    sourceTag: "release-v2",
    packages: {
      "@efkit/core": {
        version: "1.1.0",
        sourceTag: "release-v2",
        integrity: `sha512-${Buffer.alloc(64, 3).toString("base64")}`,
      },
    },
  };
  const publishedCandidate = async () =>
    new Response(
      JSON.stringify({
        name: "@efkit/core",
        version: "1.1.0",
        dist: { integrity: pending.packages["@efkit/core"].integrity },
      }),
      { status: 200 },
    );
  assert.equal(await validatePromotion([pending], "candidate", root, publishedCandidate), pending);
  await assert.rejects(
    () => validatePromotion([pending], "missing", root, publishedCandidate),
    /Pending snapshot not found/,
  );
  await assert.rejects(
    () =>
      validatePromotion(
        [pending],
        "candidate",
        root,
        async () => new Response(null, { status: 404 }),
      ),
    /HTTP 404/,
  );
  await write("untracked.txt", "unexpected");
  assert.throws(() => validateCheckout(root, "release-v2"), /must be clean/);
  await assert.rejects(
    () => validatePromotion([pending], "candidate", root, publishedCandidate),
    /must be clean/,
  );
  await rm(join(root, "untracked.txt"));

  await mkdir(join(root, "apps/docs/src/content/docs/v2/reference"), { recursive: true });
  await Promise.all(
    ["core", "core--extension", "cache"].map(async (reference) => {
      await mkdir(join(root, "apps/docs/src/content/docs/v2/api", reference), { recursive: true });
      await write(
        `apps/docs/src/content/docs/v2/api/${reference}/index.md`,
        "---\ntitle: Reference\n---\n",
      );
    }),
  );
  await mkdir(join(root, "apps/docs/src/content/versions"), { recursive: true });
  await write("apps/docs/src/content/docs/v2/index.md", "---\ntitle: v2\n---\n");
  await write("apps/docs/src/content/versions/v2.json", "{}");
  const index =
    "| `@efkit/core` | `1.0.0` | [@efkit/core](/v2/api/core/), [@efkit/core/extension](/v2/api/core--extension/) |\n| `@efkit/cache` | `2.0.0` | [@efkit/cache](/v2/api/cache/) |\n";
  await write("apps/docs/src/content/docs/v2/reference/packages.md", index);
  await mkdir(join(root, "packed"));
  const coreIntegrity = await pack("@efkit/core", "1.0.0");
  const cacheIntegrity = await pack("@efkit/cache", "2.0.0");
  const snapshot = {
    slug: "v2",
    sourceTag: "release-v2",
    status: "stable",
    packages: {
      "@efkit/core": {
        version: "1.0.0",
        sourceTag: "foundation-v1",
        integrity: coreIntegrity,
      },
      "@efkit/cache": {
        version: "2.0.0",
        sourceTag: "release-v2",
        integrity: cacheIntegrity,
      },
    },
  };
  validateSnapshots([snapshot], root);
  await verifyPackedPackages(snapshot.packages, join(root, "packed"), root);
  const coreTarball = join(root, "packed/efkit-core-1.0.0.tgz");
  const original = await readFile(coreTarball);
  await writeFile(coreTarball, Buffer.concat([original, Buffer.from("tampered")]));
  await assert.rejects(
    () => verifyPackedPackages(snapshot.packages, join(root, "packed"), root),
    /integrity does not match/,
  );
  await writeFile(coreTarball, original);
  const wrongIdentity = await pack("@efkit/core", "1.0.0", { manifestName: "@efkit/other" });
  await assert.rejects(
    () =>
      verifyPackedPackages(
        { "@efkit/core": { ...snapshot.packages["@efkit/core"], integrity: wrongIdentity } },
        join(root, "packed"),
        root,
      ),
    /identity does not match/,
  );
  const wrongExports = await pack("@efkit/core", "1.0.0", { exports: cacheExports });
  await assert.rejects(
    () =>
      verifyPackedPackages(
        { "@efkit/core": { ...snapshot.packages["@efkit/core"], integrity: wrongExports } },
        join(root, "packed"),
        root,
      ),
    /exports do not match/,
  );
  const missingFile = await pack("@efkit/core", "1.0.0", { omit: "extension.d.ts" });
  await assert.rejects(
    () =>
      verifyPackedPackages(
        { "@efkit/core": { ...snapshot.packages["@efkit/core"], integrity: missingFile } },
        join(root, "packed"),
        root,
      ),
    /missing an exported file/,
  );
  await writeFile(coreTarball, original);
  const registry = new Map([
    [
      "https://registry.npmjs.org/%40efkit%2Fcore/1.0.0",
      {
        name: "@efkit/core",
        version: "1.0.0",
        dist: { integrity: snapshot.packages["@efkit/core"].integrity },
      },
    ],
    [
      "https://registry.npmjs.org/%40efkit%2Fcache/2.0.0",
      {
        name: "@efkit/cache",
        version: "2.0.0",
        dist: { integrity: snapshot.packages["@efkit/cache"].integrity },
      },
    ],
  ]);
  const published = async (url) =>
    registry.has(url)
      ? new Response(JSON.stringify(registry.get(url)), { status: 200 })
      : new Response(null, { status: 404 });
  await verifyPublication(snapshot.packages, published);
  await assert.rejects(
    () => verifyPublication(snapshot.packages, async () => new Response(null, { status: 404 })),
    /HTTP 404/,
  );
  await assert.rejects(
    () =>
      verifyPublication(
        snapshot.packages,
        async () =>
          new Response(
            JSON.stringify({ name: "@efkit/core", version: "1.0.0", dist: { integrity: "wrong" } }),
            { status: 200 },
          ),
      ),
    /does not match the verified artifact/,
  );
  const extension = join(root, "apps/docs/src/content/docs/v2/api/core--extension/index.md");
  await rm(extension);
  assert.throws(() => validateSnapshots([snapshot], root), /missing the reference/);
  await write(
    "apps/docs/src/content/docs/v2/api/core--extension/index.md",
    "---\ntitle: Reference\n---\n",
  );
  assert.throws(() => validateSnapshots([snapshot, snapshot], root), /unique, safe path/);
  assert.throws(
    () => validateSnapshots([{ ...snapshot, status: "unknown" }], root),
    /pending or stable/,
  );
  assert.throws(
    () => validateSnapshots([{ ...snapshot, slug: "missing" }], root),
    /missing archived/,
  );
  assert.throws(
    () => validateSnapshots([{ ...snapshot, sourceTag: "missing" }], root),
    /does not exist/,
  );
  assert.throws(
    () =>
      validateSnapshots(
        [
          {
            ...snapshot,
            packages: {
              ...snapshot.packages,
              "@efkit/core": { ...snapshot.packages["@efkit/core"], version: "1.1.0" },
            },
          },
        ],
        root,
      ),
    /does not match/,
  );
  assert.throws(
    () =>
      validateSnapshots(
        [
          {
            ...snapshot,
            packages: {
              ...snapshot.packages,
              "@efkit/core": { ...snapshot.packages["@efkit/core"], version: "1.0.0-.." },
            },
          },
        ],
        root,
      ),
    /invalid package record/,
  );
  assert.throws(
    () =>
      validateSnapshots(
        [
          {
            ...snapshot,
            packages: {
              ...snapshot.packages,
              "@efkit/core": { version: "1.0.0", sourceTag: "foundation-v1" },
            },
          },
        ],
        root,
      ),
    /invalid package record/,
  );
  await write(
    "apps/docs/src/content/docs/v2/reference/packages.md",
    index.replace(", [@efkit/core/extension](/v2/api/core--extension/)", ""),
  );
  assert.throws(() => validateSnapshots([snapshot], root), /entrypoints do not match/);
  await write(
    "apps/docs/src/content/docs/v2/reference/packages.md",
    index.replace("/v2/api/core/", "https://example.invalid/api/core/"),
  );
  assert.throws(() => validateSnapshots([snapshot], root), /links outside its snapshot/);
  await write(
    "apps/docs/src/content/docs/v2/reference/packages.md",
    index.replace("/v2/api/core--extension/", "/v2/api/core/"),
  );
  assert.throws(() => validateSnapshots([snapshot], root), /no archived reference/);
  await write("apps/docs/src/content/docs/v2/reference/packages.md", index);
  await mkdir(join(root, "apps/docs/src/content/docs/v2/api/unselected"));
  assert.throws(() => validateSnapshots([snapshot], root), /outside its package set/);
  await rm(join(root, "apps/docs/src/content/docs/v2/api/unselected"), { recursive: true });
  await write(
    "apps/docs/src/content/docs/v2/reference/packages.md",
    index.replace("1.0.0", "1.1.0"),
  );
  assert.throws(() => validateSnapshots([snapshot], root), /does not match/);
  console.log(
    "Verified snapshot tags, package indexes, packed artifacts, and registry comparisons.",
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
