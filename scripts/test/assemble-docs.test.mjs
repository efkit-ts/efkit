import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scripts = fileURLToPath(new URL("../", import.meta.url));
const legacyHeader = '<span data-efkit-version-selector class="astro-legacy">Development</span>';
const hydratedHeader =
  '<astro-island component-url="/_astro/VersionSelector.js"><div data-efkit-version-selector data-options="[]">Development</div><!--astro:end--></astro-island>';

function document(header, content) {
  return `<html><head></head><body><header>${header}</header><main>${content}</main></body></html>`;
}

async function exercise({
  corrupt = false,
  link = false,
  alpha = "3.0.0-alpha.1",
  stableHydrated = false,
  alphaHasGuide = true,
} = {}) {
  const temporary = await mkdtemp(path.join(tmpdir(), "efkit-docs-test-"));
  try {
    const releases = [];
    const assets = {};
    for (const [version, prerelease] of [
      ["1.2.0", false],
      ["2.0.0", false],
      [alpha, true],
    ]) {
      const source = path.join(temporary, version);
      await mkdir(source);
      const header =
        version === "1.2.0" ? "" : prerelease || stableHydrated ? hydratedHeader : legacyHeader;
      await writeFile(path.join(source, "index.html"), document(header, version));
      if (header && (!prerelease || alphaHasGuide)) {
        await mkdir(path.join(source, "guide"));
        await writeFile(path.join(source, "guide/index.html"), document(header, "Guide"));
      }
      if (link && version === "2.0.0") {
        await symlink("/tmp", path.join(source, "escape"));
      }
      const archive = path.join(temporary, `${version}.tar.gz`);
      execFileSync("tar", ["-czf", archive, "-C", source, "."]);
      const bytes = await readFile(archive);
      const name = `docs-v${version}.tar.gz`;
      const assetPath = `/efkit-ts/efkit/releases/download/v${version}/${name}`;
      const digest =
        corrupt && version === "2.0.0"
          ? "0".repeat(64)
          : createHash("sha256").update(bytes).digest("hex");
      assets[assetPath] = bytes.toString("base64");
      releases.push({
        tag_name: `v${version}`,
        prerelease,
        draft: false,
        assets: [
          {
            name,
            digest: `sha256:${digest}`,
            browser_download_url: `https://github.com${assetPath}`,
          },
        ],
      });
    }
    const fixture = path.join(temporary, "fixture.json");
    const output = path.join(temporary, "site");
    await writeFile(fixture, JSON.stringify({ releases, assets }));
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        path.join(scripts, "test/docs-preload.mjs"),
        path.join(scripts, "assemble-docs.mjs"),
      ],
      {
        cwd: path.resolve(scripts, ".."),
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_REPOSITORY: "efkit-ts/efkit",
          GITHUB_TOKEN: "test-token",
          EFKIT_DOCS_BASE: "/efkit",
          DOCS_OUTPUT: output,
          MOCK_DOCS_FIXTURE: fixture,
        },
      },
    );
    if (result.status !== 0) {
      return { result };
    }
    const read = (file) => readFile(path.join(output, file), "utf8");
    const [page, guide, v1, root, next, json] = await Promise.all(
      [
        "v2/index.html",
        "v2/guide/index.html",
        "v1/index.html",
        "index.html",
        `v${alpha.split(".")[0]}-alpha/index.html`,
        "versions.json",
      ].map(read),
    );
    return { result, page, guide, v1, root, next, manifest: JSON.parse(json) };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

await test("lists the latest stable and a later alpha in legacy and archived hydrated selectors", async () => {
  const { result, page, guide, v1, root, next, manifest } = await exercise();
  assert.equal(result.status, 0, result.stderr);
  assert.match(page, /<details[^>]*data-efkit-version-selector/);
  assert.match(
    page,
    /aria-label="Documentation version: v2 2\.0\.0"[^>]*><span class="docs-version-major">v2\.0\.0<\/span><span class="docs-version-channel">latest<\/span>/,
  );
  assert.deepEqual(
    [
      ...page.matchAll(
        /docs-version-major">(v[^<]+)<\/span><span class="docs-version-channel">(\w+)<\/span>/g,
      ),
    ].map((match) => [match[1], match[2]]),
    [
      ["v2.0.0", "latest"],
      ["v3.0.0-alpha.1", "alpha"],
      ["v2.0.0", "latest"],
    ],
  );
  assert.match(page, /href="\/efkit\/v2\/" aria-current="page"/);
  assert.match(page, /href="\/efkit\/v3-alpha\/"/);
  assert.doesNotMatch(page, />Available</);
  assert.ok(!page.includes(legacyHeader));
  assert.match(guide, /href="\/efkit\/v2\/guide\/"/);
  assert.equal(v1, document("", "1.2.0"));
  assert.match(next, /aria-label="Documentation version: v3-alpha 3\.0\.0-alpha\.1"/);
  assert.match(next, /href="\/efkit\/v2\/"/);
  assert.doesNotMatch(next, />Available</);
  assert.doesNotMatch(next, /<astro-island/);
  assert.match(root, /url=\/efkit\/v2\//);
  assert.deepEqual(
    manifest.versions.map(({ slug, version, channel, pages }) => [slug, version, channel, pages]),
    [
      ["v2", "2.0.0", "latest", ["", "guide/"]],
      ["v1", "1.2.0", "stable", [""]],
      ["v3-alpha", "3.0.0-alpha.1", "alpha", ["", "guide/"]],
    ],
  );
});

await test("updates the hydrated latest stable selector, including unavailable alpha pages", async () => {
  const { result, page, guide } = await exercise({
    stableHydrated: true,
    alphaHasGuide: false,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(page, /href="\/efkit\/v3-alpha\/"/);
  assert.match(page, /href="\/efkit\/v2\/" aria-current="page"/);
  assert.doesNotMatch(page, />Available</);
  assert.doesNotMatch(page, /<astro-island/);
  assert.match(guide, /href="\/efkit\/v3-alpha\/\?page-unavailable=1"/);
  assert.match(guide, /docs-version-availability">Unavailable/);
  assert.match(page, /The page is not available in this version/);
});

await test("distinguishes stable and newer alpha in the same major", async () => {
  const { result, page } = await exercise({
    alpha: "2.1.0-alpha.1",
    stableHydrated: true,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(page, /docs-version-major">v2\.0\.0<\/span>/);
  assert.match(page, /docs-version-major">v2\.1\.0-alpha\.1<\/span>/);
  assert.doesNotMatch(page, />Available</);
});

await test("hides an alpha that is not a later version than the latest stable", async () => {
  const { result, page, next } = await exercise({
    alpha: "2.0.0-alpha.1",
    stableHydrated: true,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(page, /href="\/efkit\/v2-alpha\/"/);
  assert.match(next, /href="\/efkit\/v2\/"/);
});

await test("rejects a damaged snapshot", async () => {
  const { result } = await exercise({ corrupt: true });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /integrity failed/);
});

await test("rejects symbolic links in a snapshot archive", async () => {
  const { result } = await exercise({ link: true });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unsupported documentation archive entry/);
});
