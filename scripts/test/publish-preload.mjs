import { appendFileSync, readFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const child = require("node:child_process");
const registry = JSON.parse(readFileSync(process.env.MOCK_REGISTRY, "utf8"));
const plan = JSON.parse(
  readFileSync(path.join(process.env.RELEASE_OUTPUT, "publish-plan.json"), "utf8"),
);
globalThis.fetch = async (input) => {
  const metadata = registry[decodeURIComponent(new URL(input).pathname.slice(1))];
  return metadata
    ? new Response(JSON.stringify(metadata), { status: 200 })
    : new Response(null, { status: 404 });
};
child.execFileSync = (command, args, options) => {
  appendFileSync(process.env.MOCK_COMMANDS, `${JSON.stringify([command, ...args])}\n`);
  if (command === "npm" && !(options?.timeout > 0)) {
    throw new Error("npm runs without a timeout");
  }
  if (command === "npm" && process.env.MOCK_NPM_TIMES_OUT) {
    throw Object.assign(new Error("spawnSync npm ETIMEDOUT"), { code: "ETIMEDOUT" });
  }
  if (command === "npm" && args[0] === "publish") {
    const entry = plan.plan.flat().find((item) => item.tarball.path === path.basename(args[1]));
    const metadata = (registry[entry.name] ??= { versions: {}, "dist-tags": {} });
    metadata.versions[entry.version] = { dist: { integrity: entry.tarball.integrity } };
    metadata["dist-tags"][entry.tag] = entry.version;
  } else if (command === "npm" && args[0] === "dist-tag") {
    const value = args[2];
    const separator = value.lastIndexOf("@");
    registry[value.slice(0, separator)]["dist-tags"][args[3]] = value.slice(separator + 1);
  }
  return Buffer.alloc(0);
};
syncBuiltinESMExports();
