import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { taggedPackageManifest } from "./tagged-package-manifest.mjs";

const git = (root, ...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });

await test("a tag's manifests are found by package name, whatever the folder is called", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "efkit-tagged-"));
  try {
    const packages = {
      "packages/core/core": "@efkit/core",
      "packages/ui/ui-vite": "@efkit/vite",
      "packages/ui/ui-platform": "@efkit/ui-platform",
      "packages/flat-old": "@efkit/flat-old",
    };
    for (const [directory, name] of Object.entries(packages)) {
      await mkdir(path.join(root, directory), { recursive: true });
      await writeFile(
        path.join(root, directory, "package.json"),
        JSON.stringify({ name, version: "1.0.0" }),
      );
    }
    await mkdir(path.join(root, "apps/efkit"), { recursive: true });
    await writeFile(
      path.join(root, "apps/efkit/package.json"),
      JSON.stringify({ name: "@efkit/create", version: "1.0.0" }),
    );
    git(root, "init", "-q");
    git(root, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A");
    git(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "tagged");
    git(root, "tag", "v1.0.0");
    const manifest = (name) => taggedPackageManifest(root, name, "v1.0.0").name;
    assert.equal(manifest("@efkit/core"), "@efkit/core");
    assert.equal(manifest("@efkit/ui-platform"), "@efkit/ui-platform");
    // The folder is `ui-vite`, not `vite`.
    assert.equal(manifest("@efkit/vite"), "@efkit/vite");
    assert.equal(manifest("@efkit/flat-old"), "@efkit/flat-old");
    assert.equal(manifest("@efkit/create"), "@efkit/create");
    assert.throws(
      () => manifest("@efkit/absent"),
      /Package manifest is missing in refs\/tags\/v1.0.0: @efkit\/absent/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
