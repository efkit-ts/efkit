import assert from "node:assert/strict";
import { test } from "node:test";
import { docsAssembly } from "../docs-assembly.mjs";

function release(version, prerelease = false) {
  return {
    tag_name: `v${version}`,
    prerelease,
    draft: false,
    assets: [{ name: `docs-v${version}.tar.gz`, digest: `sha256:${"a".repeat(64)}` }],
  };
}

await test("retains the newest stable release of every major and the newest alpha", () => {
  const snapshots = docsAssembly.select([
    release("1.0.0"),
    release("2.0.0"),
    release("1.2.1"),
    release("3.0.0-alpha.2", true),
    release("3.0.0-alpha.1", true),
  ]);
  assert.deepEqual(
    snapshots.map(({ slug, version }) => [slug, version]),
    [
      ["v2", "2.0.0"],
      ["v1", "1.2.1"],
      ["next", "3.0.0-alpha.2"],
    ],
  );
  assert.match(docsAssembly.landing(snapshots, "/efkit"), /url=\/efkit\/v2\//);
  const page = docsAssembly.navigation(
    "<html><head></head><body><header><span data-efkit-version-selector>Development</span></header><main>Docs</main></body></html>",
    snapshots[1],
    snapshots,
    "/efkit",
  );
  assert.match(page, /href="\/efkit\/v1\/" aria-current="page"/);
  assert.match(page, /href="\/efkit\/next\/"/);
  assert.match(page, /<header><nav aria-label="Documentation versions"/);
  const latest = docsAssembly.navigation(
    "<html><head></head><body><header><span data-efkit-version-selector>Development</span></header><main></main></body></html>",
    snapshots[0],
    snapshots,
    "/efkit",
  );
  assert.match(
    latest,
    /<summary><span class="efkit-version-number" title="2\.0\.0">2\.0\.0<\/span> <small class="efkit-version-channel">latest<\/small><\/summary>/,
  );
  snapshots[0].pages = new Set(["", "guide/"]);
  snapshots[1].pages = new Set([""]);
  snapshots[2].pages = new Set([""]);
  const guide = docsAssembly.navigation(
    "<html><head></head><body><header><span data-efkit-version-selector>Development</span></header><main></main></body></html>",
    snapshots[0],
    snapshots,
    "/efkit",
    "guide/",
  );
  assert.match(guide, /href="\/efkit\/v2\/guide\/"/);
  assert.match(guide, /href="\/efkit\/v1\/\?page-unavailable=1"/);
});

await test("rejects a missing snapshot and an invalid page instead of dropping a version", () => {
  const missing = release("1.2.3");
  missing.assets = [];
  assert.throws(() => docsAssembly.select([missing]), /asset is missing/);
  const snapshots = docsAssembly.select([release("1.2.3")]);
  assert.throws(
    () => docsAssembly.navigation("<html></html>", snapshots[0], snapshots, "/efkit"),
    /no header version selector/,
  );
});

await test("uses alpha as the landing page before a stable release exists", () => {
  const snapshots = docsAssembly.select([release("1.0.0-alpha.1", true)]);
  assert.match(docsAssembly.landing(snapshots, "/efkit"), /url=\/efkit\/next\//);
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
