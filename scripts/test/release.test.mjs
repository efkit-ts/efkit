import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { releaseModel } from "../release-model.mjs";

await test("commitlint accepts conventional messages and rejects nonconventional messages", () => {
  const cwd = fileURLToPath(new URL("../..", import.meta.url));
  const valid = spawnSync("pnpm", ["exec", "commitlint"], {
    cwd,
    input:
      "feat(api)!: change contract\n\nBREAKING CHANGE: the contract changed\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>\n",
    encoding: "utf8",
  });
  const invalid = spawnSync("pnpm", ["exec", "commitlint"], {
    cwd,
    input: "change the contract\n",
    encoding: "utf8",
  });
  assert.equal(valid.status, 0, valid.stderr);
  assert.notEqual(invalid.status, 0);
});

await test("conventional commits select the strongest releasable change", () => {
  assert.equal(releaseModel.impact(["docs: update"]), "patch");
  assert.equal(releaseModel.impact(["perf(core): improve throughput"]), "patch");
  assert.equal(releaseModel.impact(["chore: update tooling", "test: add coverage"]), null);
  assert.equal(releaseModel.impact(["fix: correct error", "feat(api): add option"]), "minor");
  assert.equal(releaseModel.impact(["feat(api)!: change contract"]), "major");
  assert.equal(releaseModel.impact(["refactor: update\n\nBREAKING CHANGE: incompatible"]), "major");
});

await test("alpha versions advance without reducing a pending release", () => {
  assert.equal(
    releaseModel.alphaVersion({
      latestAlpha: "1.0.0-alpha.0",
      latestStable: null,
      recentImpact: "minor",
      stableImpact: null,
    }),
    "1.0.0-alpha.1",
  );
  assert.equal(
    releaseModel.alphaVersion({
      latestAlpha: "1.1.0-alpha.1",
      latestStable: "1.0.0",
      recentImpact: "patch",
      stableImpact: "minor",
    }),
    "1.1.0-alpha.2",
  );
  assert.equal(
    releaseModel.alphaVersion({
      latestAlpha: "1.1.0-alpha.1",
      latestStable: "1.0.0",
      recentImpact: "major",
      stableImpact: "major",
    }),
    "2.0.0-alpha.0",
  );
  assert.equal(
    releaseModel.alphaVersion({
      latestAlpha: null,
      latestStable: "1.2.3",
      recentImpact: "patch",
      stableImpact: "patch",
    }),
    "1.2.4-alpha.0",
  );
  assert.equal(
    releaseModel.alphaVersion({
      latestAlpha: "1.2.4-alpha.0",
      latestStable: "1.2.3",
      recentImpact: "patch",
      stableImpact: "patch",
    }),
    "1.2.4-alpha.1",
  );
  assert.equal(releaseModel.alphaVersion({ recentImpact: null }), null);
});

await test("stable promotion validates explicit and inferred versions", () => {
  const releases = { latestAlpha: "1.2.0-alpha.4", latestStable: "1.1.0" };
  assert.equal(releaseModel.stableVersion({ ...releases, recentImpact: "minor" }), "1.2.0");
  assert.equal(releaseModel.stableVersion({ ...releases, requested: "2.0.0" }), "2.0.0");
  assert.equal(
    releaseModel.stableVersion({ latestStable: "1.2.3", recentImpact: "patch" }),
    "1.2.4",
  );
  assert.equal(releaseModel.stableVersion({ latestStable: "1.2.3", recentImpact: null }), null);
  for (const requested of ["1.1.0", "1.1.9", "2.0.0-alpha.0", "1.0", "v2.0.0"]) {
    assert.throws(() => releaseModel.stableVersion({ ...releases, requested }));
  }
  assert.equal(
    releaseModel.stableVersion({
      latestAlpha: "1.2.0-alpha.1",
      latestStable: "1.2.0",
      recentImpact: "patch",
    }),
    "1.2.1",
  );
});

await test("release preparation refuses untracked source files", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "efkit-release-dirty-"));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, env, stdio: "pipe" });
    git("init", "-q");
    await writeFile(path.join(root, "tracked"), "tracked\n");
    git("add", "tracked");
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
      "test: release source",
      "-m",
      "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>",
    );
    await writeFile(path.join(root, "untracked"), "unexpected\n");
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("../prepare-release.mjs", import.meta.url)), "alpha"],
      { cwd: root, env: { ...env, RELEASE_OUTPUT: path.join(root, "output") }, encoding: "utf8" },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /checkout must be clean/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

await test("rerunning a completed release does not publish it again", async () => {
  const temporary = await mkdtemp(path.join(tmpdir(), "efkit-release-complete-"));
  const root = path.join(temporary, "repo");
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    HUSKY: "0",
  };
  try {
    await mkdir(root);
    const git = (...args) =>
      execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: "pipe" }).trim();
    const identity = [
      "-c",
      "user.name=Efkit Test",
      "-c",
      "user.email=efkit-test@example.invalid",
      "-c",
      "commit.gpgsign=false",
    ];
    const trailer = "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>";
    git("init", "-q");
    git(
      ...identity,
      "commit",
      "--allow-empty",
      "--no-verify",
      "-qm",
      "feat: release source",
      "-m",
      trailer,
    );
    const branch = git("branch", "--show-current");
    const source = git("rev-parse", "HEAD");
    git("switch", "--detach");
    git(
      ...identity,
      "commit",
      "--allow-empty",
      "--no-verify",
      "-qm",
      "chore(release): v1.2.3",
      "-m",
      `Efkit-Release-Source: ${source}`,
      "-m",
      trailer,
    );
    git("tag", "v1.2.3");
    git("switch", branch);
    const output = path.join(temporary, "outputs");
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        fileURLToPath(new URL("./recovery-preload.mjs", import.meta.url)),
        fileURLToPath(new URL("../prepare-release.mjs", import.meta.url)),
        "latest",
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...env,
          GITHUB_REPOSITORY: "example/repo",
          GITHUB_TOKEN: "test-token",
          GITHUB_OUTPUT: output,
          RELEASE_OUTPUT: path.join(temporary, "release"),
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /already complete/);
    assert.equal(await readFile(output, "utf8"), "ready=false\n");
    assert.equal(git("rev-parse", "HEAD"), source);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

await test("superseded commits are skipped and divergent release history fails", async () => {
  const temporary = await mkdtemp(path.join(tmpdir(), "efkit-release-order-"));
  const root = path.join(temporary, "repo");
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    HUSKY: "0",
  };
  try {
    await mkdir(root);
    const git = (...args) =>
      execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: "pipe" }).trim();
    const identity = [
      "-c",
      "user.name=Efkit Test",
      "-c",
      "user.email=efkit-test@example.invalid",
      "-c",
      "commit.gpgsign=false",
    ];
    const trailer = "Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>";
    const commit = (subject, body) =>
      git(
        ...identity,
        "commit",
        "--allow-empty",
        "--no-verify",
        "-qm",
        subject,
        ...(body ? ["-m", body] : []),
        "-m",
        trailer,
      );
    git("init", "-q");
    commit("feat: initial source");
    const older = git("rev-parse", "HEAD");
    commit("fix: newer source");
    const newer = git("rev-parse", "HEAD");
    git("switch", "--detach");
    commit("chore(release): v1.2.3-alpha.1", `Efkit-Release-Source: ${newer}`);
    git("tag", "v1.2.3-alpha.1");
    git("switch", "--detach", older);
    const output = path.join(temporary, "outputs");
    const run = () =>
      spawnSync(
        process.execPath,
        [fileURLToPath(new URL("../prepare-release.mjs", import.meta.url)), "alpha"],
        {
          cwd: root,
          encoding: "utf8",
          env: { ...env, GITHUB_OUTPUT: output, RELEASE_OUTPUT: path.join(temporary, "release") },
        },
      );
    const superseded = run();
    assert.equal(superseded.status, 0, superseded.stderr);
    assert.match(superseded.stdout, /superseded/);
    assert.equal(await readFile(output, "utf8"), "ready=false\n");
    git("switch", "-c", "diverged");
    commit("feat: divergent source");
    const divergent = run();
    assert.notEqual(divergent.status, 0);
    assert.match(divergent.stderr, /diverges/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
