import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { packageDirectories } from "../package-directories.mjs";

await test("package discovery ignores generated directories left by a package move", () => {
  const packages = mkdtempSync(join(tmpdir(), "efkit-package-directories-"));
  try {
    const current = join("core", "utils");
    mkdirSync(join(packages, current), { recursive: true });
    writeFileSync(join(packages, current, "package.json"), '{"name":"@efkit/utils"}');
    for (const leftover of ["dist", "node_modules"]) {
      mkdirSync(join(packages, "utils", leftover), { recursive: true });
    }
    assert.deepEqual(packageDirectories(packages), { utils: current });
  } finally {
    rmSync(packages, { recursive: true, force: true });
  }
});

await test("utils permits external libraries but rejects Efkit, Effect and Node dependencies", () => {
  const directory = mkdtempSync("packages/core/utils/src/dependency-test-");
  try {
    const fixtures = {
      external: 'import "jmespath";',
      efkit: 'import "@efkit/core";',
      effect: 'import "effect";',
      effectType: 'import type { Effect } from "effect";',
      effectScoped: 'import "@effect/vitest";',
      node: 'import "node:fs";',
      nodeBare: 'import "fs";',
    };
    for (const [name, source] of Object.entries(fixtures)) {
      writeFileSync(join(directory, `${name}.ts`), source);
    }

    const result = spawnSync("pnpm", ["exec", "depcruise", "-T", "json", directory], {
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout, result.stderr);
    const report = JSON.parse(result.stdout);
    const violations = (name) =>
      report.summary.violations
        .filter((violation) => violation.from === `${directory}/${name}.ts`)
        .map((violation) => violation.rule.name);
    assert.deepEqual(violations("external"), []);
    assert.ok(violations("efkit").includes("utils-is-self-contained"));
    assert.ok(violations("effect").includes("utils-is-self-contained"));
    assert.ok(violations("effectType").includes("utils-is-self-contained"));
    assert.ok(violations("effectScoped").includes("utils-is-self-contained"));
    assert.ok(violations("node").includes("utils-no-node-builtins"));
    assert.ok(violations("nodeBare").includes("utils-no-node-builtins"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
