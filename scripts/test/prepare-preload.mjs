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
syncBuiltinESMExports();
