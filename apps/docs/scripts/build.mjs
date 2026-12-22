import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";

const useBun = process.env.EFKIT_DOCS_BUILD_WITH_BUN === "1";
const tool = (command, ...args) =>
  useBun ? ["bun", ["run", "--bun", command, ...args]] : [command, args];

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
  // The generated examples' schema CLIs run under Node.
  [process.execPath, ["scripts/check-artifacts.mjs", "--write"]],
  [useBun ? "bun" : process.execPath, ["scripts/reference-index.mjs"]],
  tool("tsc", "--noEmit", "-p", "tsconfig.typedoc.json"),
  tool("astro", "sync"),
  tool("astro", "check"),
  tool("astro", "build", "--force"),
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
