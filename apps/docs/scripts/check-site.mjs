import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The `@efkit/docs` checks `pnpm docs:site:check` runs after `build`, in order. */
export const checks = Object.freeze([
  "check:links",
  "check:llms",
  "check:references",
  "check:versions",
  "check:snapshot-manifest",
  "check:first-run",
  "check:nest-example",
  "check:core",
  "check:scaffolder",
  "check:artifacts",
  "check:example-hosts",
  "check:transports",
  "check:browser",
]);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const script of ["build", ...checks]) {
    const result = spawnSync("pnpm", ["run", script], { stdio: "inherit" }); // NOSONAR: developer toolchain, PATH is trusted
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      process.exit(result.status ?? 1);
    }
  }
  console.log(`Built the documentation site and passed its ${checks.length} checks.`);
}
