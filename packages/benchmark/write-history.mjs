import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderReport } from "./render-report.mjs";

export function writeHistory(
  directory = fileURLToPath(new URL("./results/", import.meta.url)),
  options,
) {
  mkdirSync(directory, { recursive: true });
  const runs = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => {
      const path = join(directory, entry.name);
      let report;
      try {
        report = JSON.parse(readFileSync(path, "utf8"));
      } catch (error) {
        throw new Error(`Cannot read benchmark report: ${path}`, { cause: error });
      }
      if (
        report === null ||
        typeof report !== "object" ||
        !Number.isFinite(report.startTime) ||
        !Array.isArray(report.testResults)
      ) {
        throw new TypeError(`Invalid benchmark report: ${path}`);
      }
      return { name: entry.name, report };
    })
    .sort(
      (left, right) =>
        right.report.startTime - left.report.startTime || right.name.localeCompare(left.name),
    );
  const path = join(directory, "index.html");
  const temporary = join(directory, `.index-${process.pid}.tmp`);
  try {
    writeFileSync(temporary, renderReport(runs, options));
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return path;
}
