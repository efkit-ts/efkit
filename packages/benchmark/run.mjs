import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const results = fileURLToPath(new URL("./results/", import.meta.url));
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
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit" },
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
