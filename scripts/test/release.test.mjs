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

await test("conventional commits provide changelog entries without selecting a version", () => {
  assert.equal(releaseModel.note("docs: update"), "- docs: update");
  assert.equal(
    releaseModel.note("perf(core): improve throughput"),
    "- perf(core): improve throughput",
  );
  assert.equal(releaseModel.note("chore: update tooling"), undefined);
  assert.equal(releaseModel.note("test: add coverage"), undefined);
  assert.equal(releaseModel.note("feat(api)!: change contract"), "- feat(api)!: change contract");
  assert.equal(
    releaseModel.note("refactor: update\n\nBREAKING CHANGE: incompatible"),
    "- refactor: update",
  );
});

await test("next requires an exact alpha version and never goes backward", () => {
  const tags = { mode: "alpha", latestStable: "2.0.1", latestAlpha: "2.0.0-alpha.2" };
  releaseModel.assertNewRelease({ ...tags, version: "3.0.0-alpha.0" });
  releaseModel.assertNewRelease({ ...tags, version: "4.0.0-alpha.7" });
  for (const version of ["3.0.0", "3.0.0-beta.0", "3.0.0-alpha"]) {
    assert.throws(() => releaseModel.assertNewRelease({ ...tags, version }), /alpha/);
  }
  assert.throws(
    () => releaseModel.assertNewRelease({ ...tags, version: "2.0.0-alpha.3" }),
    /must be newer than 2\.0\.1/,
  );
  assert.throws(
    () =>
      releaseModel.assertNewRelease({ ...tags, latestStable: "3.0.0", version: "3.0.0-alpha.0" }),
    /must be newer than 3\.0\.0/,
  );
  assert.throws(
    () =>
      releaseModel.assertNewRelease({
        ...tags,
        latestAlpha: "3.0.0-alpha.2",
        version: "3.0.0-alpha.1",
      }),
    /must be newer than 3\.0\.0-alpha\.2/,
  );
});

await test("main accepts exact newer stable versions and runtime changes", () => {
  const release = {
    mode: "latest",
    version: "3.0.0",
    latestStable: "2.0.1",
    latestAlpha: "3.0.0-alpha.0",
    changedPaths: ["packages/core/core/src/index.ts"],
  };
  releaseModel.assertNewRelease(release);
  releaseModel.assertNewRelease({ ...release, version: "3.2.1" });
  for (const version of ["2.0.0", "2.0.1"]) {
    assert.throws(() => releaseModel.assertNewRelease({ ...release, version }), /newer/);
  }
  assert.throws(
    () => releaseModel.assertNewRelease({ ...release, version: "3.0.0-alpha.1" }),
    /stable/,
  );
});

await test("automatic versions follow commit impact and advance alpha after stable", () => {
  const stable = { mode: "latest", latestStable: "2.0.1", latestAlpha: "3.0.0-alpha.0" };
  assert.equal(
    releaseModel.automaticVersion({ ...stable, messages: ["fix: repair behavior"] }),
    "2.0.2",
  );
  assert.equal(
    releaseModel.automaticVersion({ ...stable, messages: ["feat: add behavior"] }),
    "2.1.0",
  );
  assert.equal(
    releaseModel.automaticVersion({
      ...stable,
      messages: ["fix: repair behavior", "feat(api)!: change contract"],
    }),
    "3.0.0",
  );
  assert.equal(
    releaseModel.automaticVersion({ ...stable, messages: ["chore: update tooling"] }),
    null,
  );
  assert.equal(
    releaseModel.automaticVersion({
      mode: "alpha",
      latestStable: "3.0.0",
      latestAlpha: "3.0.0-alpha.5",
      messages: ["fix: repair behavior"],
    }),
    "3.1.0-alpha.0",
  );
  assert.equal(
    releaseModel.automaticVersion({
      mode: "alpha",
      latestStable: "3.0.0",
      latestAlpha: "3.1.0-alpha.4",
      messages: ["feat: add behavior"],
    }),
    "3.1.0-alpha.5",
  );
});

await test("release preparation applies automatic versioning and exact overrides on both channels", async () => {
  const temporary = await mkdtemp(path.join(tmpdir(), "efkit-release-manual-"));
  const root = path.join(temporary, "repo");
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    HUSKY: "0",
  };
  try {
    await mkdir(path.join(root, "packages/core/core"), { recursive: true });
    await mkdir(path.join(root, "apps/efkit"), { recursive: true });
    const git = (...args) =>
      execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: "pipe" }).trim();
    const write = (file, data) => writeFile(path.join(root, file), data);
    git("init", "-q", "-b", "next");
    git("config", "user.name", "Efkit Test");
    git("config", "user.email", "efkit-test@example.invalid");
    git("config", "commit.gpgsign", "false");
    const commit = (subject) => {
      git("add", ".");
      git("commit", "-qm", subject);
      return git("rev-parse", "HEAD");
    };
    await write(
      "packages/core/core/package.json",
      JSON.stringify({ name: "@efkit/core", version: "2.0.0-alpha.2" }),
    );
    await write("apps/efkit/package.json", JSON.stringify({ private: true }));
    commit("feat: alpha source");
    git("tag", "v2.0.0-alpha.2");
    git("switch", "-c", "main");
    await write("README.md", "# Stable documentation\n");
    await write("packages/core/CHANGELOG.md", "# @efkit/core\n\n## 2.0.1\n\n- Stable history\n");
    commit("docs: stable source");
    git("tag", "v2.0.1");

    async function prepare(mode, requested, expected, source) {
      git("switch", "--detach", source);
      const release = path.join(temporary, expected);
      const result = spawnSync(
        process.execPath,
        [
          "--import",
          fileURLToPath(new URL("./prepare-preload.mjs", import.meta.url)),
          fileURLToPath(new URL("../prepare-release.mjs", import.meta.url)),
          mode,
          requested,
        ],
        { cwd: root, env: { ...env, RELEASE_OUTPUT: release }, encoding: "utf8" },
      );
      assert.equal(result.status, 0, result.stderr);
      const plan = JSON.parse(await readFile(path.join(release, "publish-plan.json"), "utf8"));
      assert.equal(plan.release, expected);
      assert.equal(plan.channel, mode);
      assert.equal(plan.source, source);
      assert.equal(plan.plan[0][0].version, expected);
      assert.equal(plan.plan[0][0].tarball.path, `efkit-core-${expected}.tgz`);
      assert.match(
        git("show", "-s", "--format=%B", `v${expected}`),
        new RegExp(`Efkit-Release-Source: ${source}`),
      );
    }

    git("switch", "next");
    await write("README.md", "# Alpha documentation\n");
    await prepare("alpha", "", "3.0.0-alpha.0", commit("docs: alpha update"));
    git("switch", "next");
    await write("README.md", "# Updated alpha documentation\n");
    await prepare("alpha", "3.0.0-alpha.4", "3.0.0-alpha.4", commit("docs: updated alpha"));
    git("switch", "next");
    await write("README.md", "# Later alpha documentation\n");
    await prepare("alpha", "", "3.0.0-alpha.5", commit("docs: later alpha"));
    git("switch", "main");
    git("rm", "packages/core/CHANGELOG.md");
    await write("README.md", "# Update stable documentation URLs\n");
    await prepare("latest", "", "3.0.0", commit("feat(docs)!: change documentation URLs"));
    assert.match(
      git("show", "v3.0.0:packages/core/core/CHANGELOG.md"),
      /## 2\.0\.1\n\n- Stable history/,
    );
    git("switch", "main");
    await write("README.md", "# Updated stable documentation\n");
    await prepare("latest", "3.0.2", "3.0.2", commit("docs: stable update"));
    git("switch", "next");
    await write("README.md", "# Documentation after the stable release\n");
    await prepare("alpha", "", "3.1.0-alpha.0", commit("docs: prepare the next minor"));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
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
      [fileURLToPath(new URL("../prepare-release.mjs", import.meta.url)), "alpha", "3.0.0-alpha.0"],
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
      "chore(release): v2.0.1",
      "-m",
      `Efkit-Release-Source: ${source}`,
      "-m",
      trailer,
    );
    git("tag", "v2.0.1");
    git("switch", branch);
    const output = path.join(temporary, "outputs");
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        fileURLToPath(new URL("./recovery-preload.mjs", import.meta.url)),
        fileURLToPath(new URL("../prepare-release.mjs", import.meta.url)),
        "latest",
        "2.0.1",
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

await test("automatic releases skip superseded commits while manual requests fail", async () => {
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
    const run = (requested = "") =>
      spawnSync(
        process.execPath,
        [fileURLToPath(new URL("../prepare-release.mjs", import.meta.url)), "alpha", requested],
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
    const manual = run("3.0.0-alpha.0");
    assert.notEqual(manual.status, 0, manual.stderr);
    assert.match(manual.stderr, /superseded/);
    git("switch", "-c", "diverged");
    commit("feat: divergent source");
    const divergent = run();
    assert.notEqual(divergent.status, 0);
    assert.match(divergent.stderr, /diverges/);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
