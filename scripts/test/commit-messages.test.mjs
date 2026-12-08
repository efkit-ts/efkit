import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const workflow = await readFile(path.join(root, ".github/workflows/ci.yml"), "utf8");
const command = workflow
  .split("      - name: Check commit messages\n")[1]
  .split("        run: |\n")[1]
  .split("      - run:")[0]
  .replace(/^ {10}/gm, "");

async function fixture(run) {
  const cwd = await mkdtemp(path.join(tmpdir(), "efkit-commit-messages-"));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    await mkdir(path.join(cwd, "bin"));
    await writeFile(
      path.join(cwd, "bin/pnpm"),
      `#!/bin/sh\nshift 2\nexec "${path.join(root, "node_modules/.bin/commitlint")}" --cwd "${root}" "$@"\n`,
      { mode: 0o755 },
    );
    git("commit", "--allow-empty", "-qm", "chore: base");
    const base = git("rev-parse", "HEAD");
    const commit = (message) => git("commit", "--allow-empty", "-qm", message);
    const check = (event = "pull_request") =>
      spawnSync("bash", ["-e", "-o", "pipefail", "-c", command], {
        cwd,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${path.join(cwd, "bin")}:${process.env.PATH}`,
          GIT_DIR: path.join(cwd, ".git"),
          GIT_WORK_TREE: cwd,
          BASE: base,
          HEAD: git("rev-parse", "HEAD"),
          EVENT_NAME: event,
        },
      });
    await run({ cwd, git, commit, check });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

await test("allows only an empty first plan commit on pull requests", async () => {
  await fixture(async ({ commit, check }) => {
    commit("Initial plan");
    commit("feat: implement feature");
    const result = check();
    assert.equal(result.status, 0, result.stderr + result.stdout);
    const push = check("push");
    assert.notEqual(push.status, 0);
    assert.match(push.stdout, /Initial plan/);
    commit("invalid follow-up");
    const invalid = check();
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stdout, /invalid follow-up/);
  });
});

await test("does not exclude a plan commit with changes", async () => {
  await fixture(async ({ cwd, git, check }) => {
    await writeFile(path.join(cwd, "change"), "content");
    git("add", "change");
    git("commit", "-qm", "Initial plan");
    const result = check();
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /Initial plan/);
  });
});

await test("does not exclude a later plan commit", async () => {
  await fixture(async ({ commit, check }) => {
    commit("feat: implement feature");
    commit("Initial plan");
    const result = check();
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /Initial plan/);
  });
});
