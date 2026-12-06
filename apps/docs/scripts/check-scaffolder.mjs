import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve("../..");
const directory = await mkdtemp(join(tmpdir(), "efkit-docs-scaffold-"));
const project = join(directory, "demo");

function run(command, args, cwd) {
  try {
    return execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch (error) {
    if (error.stdout) {
      process.stderr.write(error.stdout);
    }
    if (error.stderr) {
      process.stderr.write(error.stderr);
    }
    throw error;
  }
}

try {
  run(
    process.execPath,
    [
      join(root, "apps/efkit/dist/create.js"),
      "demo",
      "--runtime",
      "node",
      "--package-manager",
      "pnpm",
      "--efkit-source",
      root,
      "--install",
    ],
    directory,
  );
  run(
    "pnpm",
    [
      "exec",
      "efkit",
      "module:add",
      "--name",
      "user",
      "--capability",
      "plain",
      "--efkit-source",
      root,
    ],
    project,
  );
  await access(join(project, "src/modules/user/user.module.ts"));
  run("pnpm", ["install"], project);
  run("pnpm", ["build"], project);
  assert.match(run(process.execPath, ["dist/index.js"], project), /Application initialized/);
  console.log("Verified project scaffolding, module generation, build, and startup.");
} finally {
  await rm(directory, { recursive: true, force: true });
}
