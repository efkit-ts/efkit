import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const express = process.argv.includes("--compare-express");
const comparison = express || process.argv.includes("--compare-nestjs");
const args = process.argv
  .slice(2)
  .filter((argument) => !["--compare-nestjs", "--compare-express"].includes(argument));
const results = fileURLToPath(
  new URL(comparison ? "./results/nestjs/" : "./results/", import.meta.url),
);
const timestamp = new Date().toISOString().replaceAll(":", "-");
const report = join(results, `${timestamp}-${process.pid}.json`);
const require = createRequire(import.meta.url);
const vitest = join(dirname(require.resolve("vitest/package.json")), "vitest.mjs");

mkdirSync(results, { recursive: true });
const result = spawnSync(
  process.execPath,
  [
    vitest,
    "bench",
    "--run",
    "--no-file-parallelism",
    "--reporter=verbose",
    "--reporter=json",
    `--outputFile.json=${report}`,
    comparison
      ? "packages/benchmark/bench/nestjs.bench.ts"
      : "--exclude=packages/benchmark/bench/nestjs.bench.ts",
    ...args,
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      EFFEX_TRACE_TIMING: "0",
      EFFEX_BENCH_NEST_ADAPTER: express ? "express" : "fastify",
    },
  },
);
if (result.error) {
  throw result.error;
}
if (!existsSync(report)) {
  console.error(`Benchmark report was not written: ${report}`);
  process.exitCode = result.status || 1;
} else {
  process.exitCode = result.status ?? 1;
}
