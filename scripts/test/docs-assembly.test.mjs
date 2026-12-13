import assert from "node:assert/strict";
import { test } from "node:test";
import { docsAssembly } from "../docs-assembly.mjs";
import { nextSlug } from "../next-slug.mjs";

function release(version, prerelease = false) {
  return {
    tag_name: `v${version}`,
    prerelease,
    draft: false,
    assets: [{ name: `docs-v${version}.tar.gz`, digest: `sha256:${"a".repeat(64)}` }],
  };
}

await test("retains the newest stable and alpha release of each major", () => {
  const snapshots = docsAssembly.select([
    release("1.0.0"),
    release("2.0.0"),
    release("1.2.1"),
    release("3.0.0-alpha.2", true),
    release("3.0.0-alpha.1", true),
    release("2.1.0-alpha.0", true),
  ]);
  assert.deepEqual(
    snapshots.map(({ slug, version }) => [slug, version]),
    [
      ["v2", "2.0.0"],
      ["v1", "1.2.1"],
      ["v3-alpha", "3.0.0-alpha.2"],
      ["v2-alpha", "2.1.0-alpha.0"],
    ],
  );
  assert.match(docsAssembly.landing(snapshots, "/efkit"), /url=\/efkit\/v2\//);
  snapshots[0].pages = new Set(["guide/", ""]);
  snapshots[1].pages = new Set([""]);
  snapshots[2].pages = new Set([""]);
  snapshots[3].pages = new Set([""]);
  assert.deepEqual(docsAssembly.manifest(snapshots), {
    schema: 1,
    versions: [
      { slug: "v2", version: "2.0.0", channel: "latest", pages: ["", "guide/"] },
      { slug: "v1", version: "1.2.1", channel: "stable", pages: [""] },
      { slug: "v3-alpha", version: "3.0.0-alpha.2", channel: "alpha", pages: [""] },
      { slug: "v2-alpha", version: "2.1.0-alpha.0", channel: "alpha", pages: [""] },
    ],
  });
});

await test("derives the alpha slug from the newest alpha release", () => {
  assert.equal(
    nextSlug([
      release("2.0.0"),
      release("3.0.0-alpha.1", true),
      release("3.0.0-alpha.10", true),
      release("3.0.0-beta.1", true),
    ]),
    "v3-alpha",
  );
  assert.equal(nextSlug([release("2.0.0")]), "next");
});

await test("rejects a missing snapshot instead of dropping a version", () => {
  const missing = release("1.2.3");
  missing.assets = [];
  assert.throws(() => docsAssembly.select([missing]), /asset is missing/);
});

await test("uses alpha as the landing page before a stable release exists", () => {
  const snapshots = docsAssembly.select([release("1.0.0-alpha.1", true)]);
  assert.match(docsAssembly.landing(snapshots, "/efkit"), /url=\/efkit\/v1-alpha\//);
});

await test("removes historical majors only when explicitly excluded", () => {
  const snapshots = docsAssembly.select([release("1.2.3"), release("2.0.0")], [1]);
  assert.deepEqual(
    snapshots.map((snapshot) => snapshot.slug),
    ["v2"],
  );
  assert.throws(() => docsAssembly.select([release("1.2.3")], ["1"]), /unique non-negative/);
  assert.throws(
    () => docsAssembly.select([release("1.2.3"), release("2.0.0")], [2]),
    /current stable/,
  );
});
