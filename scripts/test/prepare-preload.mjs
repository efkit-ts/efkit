import childProcess from "node:child_process";
import { writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const execFileSync = childProcess.execFileSync;
childProcess.execFileSync = (command, args, options) => {
  if (command !== "pnpm") {
    return execFileSync(command, args, options);
  }
  if (args[0] === "pack" && args[1] === "--out") {
    writeFileSync(args[2], "packed test package");
  } else if (!["install", "exec", "build"].includes(args[0])) {
    throw new Error(`Unexpected pnpm command: ${args[0]}`);
  }
  return "";
};
const npmDistTags = JSON.parse(process.env.MOCK_NPM_DIST_TAGS ?? "{}");
globalThis.fetch = async (input) => {
  const url = new URL(input);
  const match = /^\/-\/package\/(.+)\/dist-tags$/.exec(url.pathname);
  if (url.hostname !== "registry.npmjs.org" || !match) {
    throw new Error(`Unexpected fetch: ${url}`);
  }
  const tags = npmDistTags[decodeURIComponent(match[1])];
  return tags
    ? new Response(JSON.stringify(tags), { status: 200 })
    : new Response('"Unauthorized"', { status: 401 });
};
syncBuiltinESMExports();
