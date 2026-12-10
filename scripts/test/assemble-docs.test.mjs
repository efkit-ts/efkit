import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scripts = fileURLToPath(new URL("../", import.meta.url));

async function exercise({ corrupt = false, link = false, development = false } = {}) {
  const temporary = await mkdtemp(path.join(tmpdir(), "efkit-docs-test-"));
  try {
    const releases = [];
    const assets = {};
    for (const [version, prerelease] of [
      ["1.2.0", false],
      ["2.0.0", false],
      ["3.0.0-alpha.1", true],
    ]) {
      const source = path.join(temporary, version);
      await mkdir(source);
      await writeFile(
        path.join(source, "index.html"),
        `<html><head></head><body><header><div data-efkit-version-selector data-options="[]">Development</div></header><main>${version}</main></body></html>`,
      );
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
    const built = path.join(temporary, "built");
    await mkdir(built);
    await writeFile(
      path.join(built, "index.html"),
      '<html><head></head><body><header><div data-efkit-version-selector data-options="[]">Development</div></header><main>branch build</main></body></html>',
    );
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
          ...(development ? { DOCS_NEXT_DIR: built } : {}),
        },
      },
    );
    const page =
      result.status === 0 ? await readFile(path.join(output, "v1/index.html"), "utf8") : "";
    const root = result.status === 0 ? await readFile(path.join(output, "index.html"), "utf8") : "";
    const next =
      result.status === 0 ? await readFile(path.join(output, "next/index.html"), "utf8") : "";
    return { result, page, root, next };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

await test("assembles stable and alpha snapshots with a shared selector", async () => {
  const { result, page, root } = await exercise();
  assert.equal(result.status, 0, result.stderr);
  assert.match(page, /&quot;href&quot;:&quot;\/efkit\/v2\/&quot;/);
  assert.match(page, /&quot;href&quot;:&quot;\/efkit\/next\/&quot;/);
  assert.match(root, /url=\/efkit\/v2\//);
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

await test("publishes the branch build for next instead of the alpha release", async () => {
  const { result, page, next } = await exercise({ development: true });
  assert.equal(result.status, 0, result.stderr);
  assert.match(next, /branch build/);
  assert.match(next, /&quot;label&quot;:&quot;next&quot;/);
  assert.match(page, /&quot;href&quot;:&quot;\/efkit\/next\/&quot;/);
});
