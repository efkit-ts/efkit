import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FrameworkId } from "./types.js";
import { allFrameworkIds, frameworkById } from "./frameworks.js";

const appRoot = fileURLToPath(new URL("../..", import.meta.url));
const metricsFile = join(appRoot, "build-metrics.json");

export function readBuildMetrics(): Record<string, number> {
  if (!existsSync(metricsFile)) {
    return {};
  }
  try {
    return JSON.parse(readFileSync(metricsFile, "utf8")) as Record<string, number>;
  } catch {
    return {};
  }
}

export function buildFrameworks(ids: readonly FrameworkId[]): Record<string, number> {
  const metrics = readBuildMetrics();
  for (const id of ids) {
    const spec = frameworkById(id);
    process.stdout.write(`Building ${spec.label} (${spec.version})... `);
    const startedAt = performance.now();
    const result = spawnSync(spec.build.command, spec.build.args, {
      cwd: spec.dir,
      env: { ...process.env, ...spec.build.env },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const duration = performance.now() - startedAt;
    if (result.status !== 0) {
      process.stdout.write("FAILED\n");
      process.stderr.write(`${result.stdout}\n${result.stderr}\n`);
      throw new Error(`Build failed for ${spec.label}`);
    }
    metrics[id] = Math.round(duration);
    process.stdout.write(`${(duration / 1000).toFixed(2)}s\n`);
  }
  writeFileSync(metricsFile, `${JSON.stringify(metrics, null, 2)}\n`);
  return metrics;
}

const invokedDirectly =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (invokedDirectly) {
  const requested = process.argv
    .find((arg) => arg.startsWith("--frameworks="))
    ?.slice("--frameworks=".length)
    .split(",")
    .filter(Boolean) as FrameworkId[] | undefined;
  buildFrameworks(requested && requested.length > 0 ? requested : allFrameworkIds);
}
