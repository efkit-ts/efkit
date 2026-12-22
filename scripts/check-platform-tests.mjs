// A test runs once, on Bun. A package source file whose behavior depends on the runtime or on the
// HTTP host, because it branches on them, needs a `*.platform.test.*` file in its package that
// serves through `#test-host`, which runs it on Bun, Node and Node with uWebSockets.js.
import { globSync, readFileSync } from "node:fs";

const branches = [
  /\bprocess\.versions\.bun\b/,
  /["']bun["']\s+in\s+process\.versions/,
  /\bBun\./,
  /\btypeof\s+Bun\b/,
  /\.source\s+instanceof\b/,
];

const exclude = (path) => path === "node_modules" || path === "dist";
const sources = globSync("packages/*/*/src/**/*.{ts,tsx}", { exclude }).filter((path) =>
  branches.some((pattern) => pattern.test(readFileSync(path, "utf8"))),
);

const missing = sources.filter((path) => {
  const pkg = path.slice(0, path.indexOf("/src/"));
  return !globSync(`${pkg}/test/**/*.platform.test.{ts,tsx}`, { exclude }).some((test) =>
    readFileSync(test, "utf8").includes('"#test-host"'),
  );
});

for (const path of missing) {
  console.error(
    `${path} branches on the runtime or host but no platform test of its package serves it.`,
  );
}
console.log(
  `${sources.length - missing.length}/${sources.length} runtime-dependent files covered.`,
);
process.exitCode = missing.length > 0 ? 1 : 0;
