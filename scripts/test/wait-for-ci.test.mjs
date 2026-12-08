import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scripts = fileURLToPath(new URL("../", import.meta.url));
const sha = "a".repeat(40);

async function check(runs) {
  const directory = await mkdtemp(path.join(tmpdir(), "efkit-ci-test-"));
  try {
    const fixture = path.join(directory, "runs.json");
    await writeFile(fixture, JSON.stringify(runs));
    return spawnSync(
      process.execPath,
      [
        "--import",
        path.join(scripts, "test/ci-preload.mjs"),
        path.join(scripts, "wait-for-ci.mjs"),
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_REPOSITORY: "efkit-ts/efkit",
          GITHUB_TOKEN: "test-token",
          GITHUB_SHA: sha,
          GITHUB_REF_NAME: "next",
          MOCK_CI_RUNS: fixture,
        },
      },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

await test("accepts only a successful CI run for the release commit and branch", async () => {
  const run = {
    id: 2,
    head_sha: sha,
    head_branch: "next",
    event: "push",
    status: "completed",
    conclusion: "success",
  };
  const result = await check([{ ...run, id: 3, head_branch: "main", conclusion: "failure" }, run]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /CI 2 passed/);
});

await test("does not accept an older success when the newest matching run failed", async () => {
  const run = { head_sha: sha, head_branch: "next", event: "push", status: "completed" };
  const result = await check([
    { ...run, id: 1, conclusion: "success" },
    { ...run, id: 2, conclusion: "failure" },
  ]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /did not succeed/);
});
