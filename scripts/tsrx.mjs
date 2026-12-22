import { spawnSync } from "node:child_process";

const modes = {
  lint: ["oxc-tsrx-lint", ["--config", "oxlint.tsrx.json"]],
  "lint:fix": ["oxc-tsrx-lint", ["--config", "oxlint.tsrx.json", "--fix"]],
  typecheck: ["oxc-tsrx-lint", ["--config", "oxlint.tsrx.json", "--type-check"]],
  format: ["oxc-tsrx-fmt", ["--config", "oxfmt.tsrx.json", "--write"]],
  "format:check": ["oxc-tsrx-fmt", ["--config", "oxfmt.tsrx.json", "--check"]],
};

const mode = process.argv[2];
const selected = modes[mode];
if (!selected) {
  console.error(`usage: node scripts/tsrx.mjs <${Object.keys(modes).join("|")}>`);
  process.exit(2);
}

const discovery = spawnSync("oxc-tsrx-lint", ["--discover", "packages", "apps", "examples"], {
  encoding: "utf8",
});
if (discovery.error) {
  throw discovery.error;
}
if (discovery.status !== 0) {
  if (discovery.stderr) {
    process.stderr.write(discovery.stderr);
  }
  if (discovery.stdout) {
    process.stdout.write(discovery.stdout);
  }
  process.exit(discovery.status ?? 1);
}

const files = JSON.parse(discovery.stdout).files;
if (!Array.isArray(files) || files.some((file) => typeof file !== "string")) {
  console.error("TSRX discovery returned an invalid file list");
  process.exit(1);
}
if (files.length === 0) {
  console.log("No .tsrx files found.");
  process.exit(0);
}

const [command, args] = selected;
const result = spawnSync(command, [...args, ...files], { encoding: "utf8" });
if (result.error) {
  throw result.error;
}
if (result.stderr) {
  process.stderr.write(result.stderr);
}
if (result.stdout) {
  if (command === "oxc-tsrx-fmt") {
    process.stdout.write(result.stdout);
  } else {
    const report = JSON.parse(result.stdout);
    if (report.diagnostics?.length) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      console.log(`Checked ${files.length} .tsrx files.`);
    }
  }
}
process.exit(result.status ?? 1);
