import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scripts = fileURLToPath(new URL("../", import.meta.url));

await test("release workflow supplies the npm environment token to the configured registry", async () => {
  const workflow = await readFile(
    new URL("../../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  const release = workflow.split("\n  release:\n")[1]?.split("\n  docs:\n")[0] ?? "";
  const setup =
    release.match(/- uses: actions\/setup-node@v7\n        with:\n(?: {10}.+\n)+/)?.[0] ?? "";
  const publish =
    release
      .split("      - name: Publish the verified tarballs\n")[1]
      ?.split("\n      - name:")[0] ?? "";
  assert.match(release, /environment: npm/);
  assert.match(setup, /registry-url: https:\/\/registry\.npmjs\.org/);
  assert.match(publish, /NODE_AUTH_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}/);
  assert.doesNotMatch(release, /EFKIT_PUBLISH_ENABLED/);
});

async function exercise(
  channel,
  version,
  registry,
  existingIntegrity,
  githubSha = "a".repeat(40),
  token = "test-token",
  staleMs = 0,
  verificationStaleMs = 0,
) {
  const directory = await mkdtemp(path.join(tmpdir(), "efkit-publish-test-"));
  try {
    const body = Buffer.from("packed release");
    const integrity = `sha512-${createHash("sha512").update(body).digest("base64")}`;
    if (existingIntegrity) {
      registry["@efkit/core"].versions[version] = {
        dist: { integrity: existingIntegrity(integrity) },
      };
    }
    const entry = {
      kind: "publish",
      name: "@efkit/core",
      version,
      tag: channel,
      access: "public",
      dependencies: [],
      tarball: { path: "core.tgz", integrity },
    };
    await writeFile(path.join(directory, "core.tgz"), body);
    await writeFile(
      path.join(directory, "publish-plan.json"),
      JSON.stringify({ source: "a".repeat(40), release: version, channel, plan: [[entry]] }),
    );
    await writeFile(path.join(directory, "registry.json"), JSON.stringify(registry));
    const log = path.join(directory, "commands");
    await writeFile(log, "");
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        path.join(scripts, "test/publish-preload.mjs"),
        path.join(scripts, "publish-release.mjs"),
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_ACTIONS: "true",
          GITHUB_SHA: githubSha,
          ACTIONS_ID_TOKEN_REQUEST_URL: "https://example.invalid",
          EFKIT_PUBLISH_ENABLED: undefined,
          NODE_AUTH_TOKEN: token,
          RELEASE_OUTPUT: directory,
          MOCK_REGISTRY: path.join(directory, "registry.json"),
          MOCK_COMMANDS: log,
          MOCK_STALE_MS: String(staleMs),
          MOCK_VERIFICATION_STALE_MS: String(verificationStaleMs),
        },
      },
    );
    return {
      result,
      commands: (await readFile(log, "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

await test("a missing npm token stops before any mutation", async () => {
  const registry = { "@efkit/core": { versions: {}, "dist-tags": {} } };
  const { result, commands } = await exercise(
    "latest",
    "1.1.0",
    registry,
    undefined,
    "a".repeat(40),
    "",
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /NPM_TOKEN/);
  assert.deepEqual(commands, []);
});

await test("stable publication permits a newer alpha without moving it", async () => {
  const registry = {
    "@efkit/core": { versions: { "2.0.0-alpha.1": {} }, "dist-tags": { alpha: "2.0.0-alpha.1" } },
  };
  const { result, commands } = await exercise("latest", "1.1.0", registry);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(commands[0][1], "publish");
  assert.equal(commands.at(-1)[0], "git");
});

await test("publication confirms through uncached registry endpoints when the packument is stale", async () => {
  const registry = { "@efkit/core": { versions: {}, "dist-tags": {} } };
  const { result, commands } = await exercise(
    "latest",
    "1.1.0",
    registry,
    undefined,
    "a".repeat(40),
    "test-token",
    600_000,
    0,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    commands.map((command) => command[0]),
    ["npm", "git"],
  );
});

await test("publication waits beyond the old six-minute verification window", async () => {
  const registry = { "@efkit/core": { versions: {}, "dist-tags": {} } };
  const { result, commands } = await exercise(
    "latest",
    "1.1.0",
    registry,
    undefined,
    "a".repeat(40),
    "test-token",
    0,
    400_000,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    commands.map((command) => command[0]),
    ["npm", "git"],
  );
});

await test("publication does not push a tag if registry verification times out", async () => {
  const registry = { "@efkit/core": { versions: {}, "dist-tags": {} } };
  const { result, commands } = await exercise(
    "latest",
    "1.1.0",
    registry,
    undefined,
    "a".repeat(40),
    "test-token",
    0,
    1_200_000,
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Registry did not confirm/);
  assert.deepEqual(
    commands.map((command) => command[0]),
    ["npm"],
  );
});

await test("a partial alpha retry reuses the same artifact and repairs its alpha tag", async () => {
  const registry = {
    "@efkit/core": { versions: { "1.0.0": {} }, "dist-tags": { latest: "1.0.0" } },
  };
  const { result, commands } = await exercise(
    "alpha",
    "1.1.0-alpha.1",
    registry,
    (integrity) => integrity,
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(commands[0].slice(0, 3), ["npm", "dist-tag", "add"]);
  assert.equal(commands.at(-1)[0], "git");
});

await test("a conflicting published version stops before any mutation", async () => {
  const registry = { "@efkit/core": { versions: {}, "dist-tags": {} } };
  const { result, commands } = await exercise("latest", "1.1.0", registry, () => "sha512-wrong");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /different contents/);
  assert.deepEqual(commands, []);
});

await test("a prerelease cannot be published using the stable channel", async () => {
  const registry = { "@efkit/core": { versions: {}, "dist-tags": {} } };
  const { result, commands } = await exercise("latest", "1.1.0-alpha.1", registry);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid release plan/);
  assert.deepEqual(commands, []);
});

await test("an alpha cannot be published for a version already released as stable", async () => {
  const registry = {
    "@efkit/core": { versions: { "1.1.0": {} }, "dist-tags": { latest: "1.1.0" } },
  };
  const { result, commands } = await exercise("alpha", "1.1.0-alpha.1", registry);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /newer than/);
  assert.deepEqual(commands, []);
});

await test("rejects a release plan for a different source commit", async () => {
  const registry = { "@efkit/core": { versions: {}, "dist-tags": {} } };
  const { result, commands } = await exercise(
    "latest",
    "1.1.0",
    registry,
    undefined,
    "b".repeat(40),
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid release plan/);
  assert.deepEqual(commands, []);
});
