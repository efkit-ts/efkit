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
    '<html><head></head><body><header><div data-efkit-version-selector data-options="[]">Development</div></header><main>Docs</main></body></html>',
    snapshots[1],
    snapshots,
    "/efkit",
  );
  assert.match(page, /&quot;href&quot;:&quot;\/efkit\/v1\/&quot;/);
  assert.match(page, /&quot;href&quot;:&quot;\/efkit\/next\/&quot;/);
  assert.match(page, /&quot;channel&quot;:&quot;alpha&quot;/);
  const latest = docsAssembly.navigation(
    '<html><head></head><body><header><div data-efkit-version-selector data-options="[]">Development</div></header><main></main></body></html>',
    snapshots[0],
    snapshots,
    "/efkit",
  );
  assert.match(
    latest,
    /&quot;label&quot;:&quot;2\.0\.0&quot;,&quot;version&quot;:&quot;2\.0\.0&quot;/,
  );
  snapshots[0].pages = new Set(["", "guide/"]);
  snapshots[1].pages = new Set([""]);
  snapshots[2].pages = new Set([""]);
  const guide = docsAssembly.navigation(
    '<html><head></head><body><header><div data-efkit-version-selector data-options="[]">Development</div></header><main></main></body></html>',
    snapshots[0],
    snapshots,
    "/efkit",
    "guide/",
  );
  assert.match(guide, /&quot;href&quot;:&quot;\/efkit\/v2\/guide\/&quot;/);
  assert.match(guide, /&quot;href&quot;:&quot;\/efkit\/v1\/\?page-unavailable=1&quot;/);
});

await test("rejects a missing snapshot instead of dropping a version", () => {
  const missing = release("1.2.3");
  missing.assets = [];
  assert.throws(() => docsAssembly.select([missing]), /asset is missing/);
});

await test("serves a page without the version selector as built", () => {
  const snapshots = docsAssembly.select([release("1.2.3")]);
  const redirect = '<html><head><meta http-equiv="refresh" content="0;url=/efkit/"></head></html>';
  assert.equal(docsAssembly.navigation(redirect, snapshots[0], snapshots, "/efkit"), redirect);
  assert.throws(
    () => docsAssembly.navigation(redirect, snapshots[0], snapshots, "efkit"),
    /Invalid documentation base path/,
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
