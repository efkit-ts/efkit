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

await test("decorates an archive built with the static version span", () => {
  const snapshots = docsAssembly.select([release("1.2.1"), release("3.0.0-alpha.2", true)]);
  for (const snapshot of snapshots) {
    snapshot.pages = new Set(["", "guide/"]);
  }
  const legacy = (main) =>
    `<html><head></head><body><header><span data-efkit-version-selector class="astro-x">Development</span></header><main>${main}</main></body></html>`;
  const page = docsAssembly.navigation(legacy("Docs"), snapshots[0], snapshots, "/efkit", "guide/");
  assert.match(page, /<nav aria-label="Documentation versions"[^>]*class="efkit-version-nav">/);
  assert.match(page, /<a href="\/efkit\/v1\/guide\/" aria-current="page">/);
  assert.match(page, /<style>\n\.efkit-version-nav/);
  assert.doesNotMatch(page, /data-efkit-version-selector/);
  assert.doesNotMatch(page, /page-unavailable/);
  const index = docsAssembly.navigation(legacy(""), snapshots[0], snapshots, "/efkit");
  assert.match(index, /id="page-unavailable" hidden[^>]*>[^<]*<\/p><script>/);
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
