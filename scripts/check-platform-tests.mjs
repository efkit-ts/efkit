// Unit tests run on one runtime, so a package source file that calls a runtime-specific API must
// be imported, by its relative path, by a `*.platform.test.*` file of its package, which runs on
// Bun, Node and Node with uWebSockets.
import { globSync, readFileSync } from "node:fs";

// Packages that run only on Node: build tooling, and the uWebSockets adapter.
const nodeOnly = [
  "packages/core/compiler/",
  "packages/core/config/",
  "packages/core/oxlint-plugin/",
  "packages/http/http-uws/",
  "packages/ui/ui-vite/",
];

const runtimeApis = [
  /^\s*import\s+(?!type\b)[^;]*?["']node:/m,
  /\b(?:import|require)\(\s*["']node:/,
  /\b(?:Compression|Decompression)Stream\b/,
  /\bBun\./,
  /\bprocess\.(?:execPath|chdir|stdin|stdout|stderr)\b/,
];

const exclude = (path) => path === "node_modules" || path === "dist";
const sources = globSync("packages/*/*/src/**/*.{ts,tsx}", { exclude }).filter(
  (path) =>
    !nodeOnly.some((prefix) => path.startsWith(prefix)) &&
    // Vite plugins run in the build, not in the application.
    !path.includes("/src/vite/") &&
    runtimeApis.some((pattern) => pattern.test(readFileSync(path, "utf8"))),
);

const missing = sources.filter((path) => {
  const index = path.indexOf("/src/");
  const imported = `${path.slice(index + 1).replace(/\.tsx?$/, "")}.js`;
  return !globSync(`${path.slice(0, index)}/test/**/*.platform.test.{ts,tsx}`, { exclude }).some(
    (test) => readFileSync(test, "utf8").includes(imported),
  );
});

for (const path of missing) {
  console.error(`${path} calls a runtime-specific API but no platform test imports it.`);
}
console.log(`${sources.length - missing.length}/${sources.length} runtime-specific files covered.`);
process.exitCode = missing.length > 0 ? 1 : 0;
