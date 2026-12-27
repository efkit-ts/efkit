// Type-checks the workspace, then the projects that cannot share the root tsconfig, then the
// documentation application, whose .astro files only `astro check` reads.
import { spawnSync } from "node:child_process";

const projects = [
  "packages/ui/ui-platform-ripple",
  "examples/example-ui-ripple",
  "packages/ui/ui-react",
  "packages/ui/ui-ripple",
  "packages/ui/ui-platform-react",
  "packages/ui/ui-platform-lit",
  "packages/ui/ui-lit",
  "examples/example-ui-react",
].map((project) => ["effect-tsgo", ["tsc", "--noEmit", "-p", `${project}/tsconfig.json`]]);

for (const [command, args] of [
  ["effect-tsgo", ["tsc", "--noEmit"]],
  ...projects,
  ["node", ["scripts/tsrx.mjs", "typecheck"]],
  ["pnpm", ["--filter", "@efkit/docs", "typecheck"]],
]) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
