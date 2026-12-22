import { spawnSync } from "node:child_process";
import { realpathSync, rmSync } from "node:fs";
import { pathsOverlap } from "./paths-overlap.mjs";

const slug = process.env.EFKIT_DOCS_PROMOTE;
const requestedBaseline = process.env.EFKIT_DOCS_PROMOTION_BASELINE;
if (slug) {
  if (!requestedBaseline) {
    throw new Error("A verified pending-site baseline is required for promotion");
  }
  const baseline = realpathSync(requestedBaseline);
  const project = realpathSync(".");
  if (pathsOverlap(baseline, project)) {
    throw new Error("The promotion baseline must be outside the documentation project");
  }
}

rmSync("src/content/docs/api", { recursive: true, force: true });
rmSync("src/content/docs/artifacts", { recursive: true, force: true });

for (const [command, args] of [
  [
    "pnpm",
    [
      "--dir",
      "../..",
      "--filter",
      "@efkit/example-grpc",
      "--filter",
      "@efkit/example-protocols",
      "-r",
      "build",
    ],
  ],
  [process.execPath, ["scripts/check-artifacts.mjs", "--write"]],
  [process.execPath, ["scripts/reference-index.mjs"]],
  ["tsc", ["--noEmit", "-p", "tsconfig.typedoc.json"]],
  ["astro", ["sync"]],
  ["astro", ["check"]],
  ["astro", ["build", "--force"]],
]) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0 || /\berror TS\d+:/i.test(result.stdout + result.stderr)) {
    process.exit(result.status || 1);
  }
}
