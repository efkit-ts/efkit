import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { verifyReleaseSnapshot } from "./verify-release-snapshot.mjs";

await test("release documentation requires the full tagged package set and matching declarations", async () => {
  const temporary = await mkdtemp(path.join(tmpdir(), "efkit-release-docs-"));
  const root = path.join(temporary, "repo");
  const packed = path.join(temporary, "packed");
  const staging = path.join(temporary, "staging/package");
  try {
    await mkdir(path.join(root, "packages/core/core/dist"), { recursive: true });
    await mkdir(path.join(staging, "dist"), { recursive: true });
    await mkdir(packed);
    const manifest = {
      name: "@efkit/core",
      version: "1.2.3",
      exports: { ".": { types: "./dist/index.d.ts", import: "./dist/index.js" } },
    };
    const body = "export declare const value: string;\n";
    await writeFile(path.join(root, ".gitignore"), "dist/\n");
    await writeFile(path.join(root, "packages/core/core/package.json"), JSON.stringify(manifest));
    await writeFile(path.join(root, "packages/core/core/dist/index.d.ts"), body);
    await writeFile(path.join(staging, "package.json"), JSON.stringify(manifest));
    await writeFile(path.join(staging, "dist/index.d.ts"), body);
    await writeFile(path.join(staging, "dist/index.js"), "export const value = 'ok';\n");
    const git = (...args) =>
      execFileSync("git", args, {
        cwd: root,
        stdio: "pipe",
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
      });
    git("init", "-q");
    git("add", ".gitignore", "packages/core/core/package.json");
    git(
      "-c",
      "user.name=Efkit Test",
      "-c",
      "user.email=efkit-test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--no-verify",
      "-qm",
      "test: release snapshot",
      "-m",
      "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>",
    );
    git("tag", "v1.2.3");
    const tarball = path.join(packed, "efkit-core-1.2.3.tgz");
    execFileSync("tar", ["-czf", tarball, "-C", path.dirname(staging), "package"]);
    const integrity = `sha512-${createHash("sha512")
      .update(await readFile(tarball))
      .digest("base64")}`;
    const plan = {
      release: "1.2.3",
      plan: [
        [
          {
            kind: "publish",
            name: "@efkit/core",
            version: "1.2.3",
            tarball: { path: path.basename(tarball), integrity },
          },
        ],
      ],
    };
    await writeFile(path.join(packed, "publish-plan.json"), JSON.stringify(plan));
    const refs = [
      {
        name: "@efkit/core",
        entrypoints: [
          { kind: "declaration", declaration: "../../packages/core/core/dist/index.d.ts" },
        ],
      },
    ];
    await verifyReleaseSnapshot(root, "1.2.3", packed, refs);
    await writeFile(
      path.join(root, "packages/core/core/dist/index.d.ts"),
      "export declare const changed: number;\n",
    );
    await assert.rejects(
      () => verifyReleaseSnapshot(root, "1.2.3", packed, refs),
      /differs from the packed artifact/,
    );
    await assert.rejects(
      () => verifyReleaseSnapshot(root, "1.2.3", packed, [...refs, { name: "@efkit/cache" }]),
      /does not cover/,
    );
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
