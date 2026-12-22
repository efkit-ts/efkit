// Runs a command, streams its output, and on failure repeats the last lines as an error
// annotation. Annotations are readable from the checks API, so a failure can be read
// without downloading the job log.
import { spawn } from "node:child_process";

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("usage: node scripts/run-annotated.mjs <command> [args...]");
  process.exit(2);
}

const ansi = new RegExp(String.raw`${String.fromCodePoint(27)}\[[0-9;]*m`, "g");
const escape = (text) =>
  text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

let tail = [];
const child = spawn(command, args, { stdio: ["inherit", "pipe", "pipe"] });
const keep = (stream, target) =>
  stream.on("data", (chunk) => {
    target.write(chunk);
    tail = [...tail, ...String(chunk).split("\n")].slice(-80);
  });
keep(child.stdout, process.stdout);
keep(child.stderr, process.stderr);

child.on("close", (code) => {
  if (code !== 0) {
    const lines = tail.join("\n").replace(ansi, "").trim().slice(-3500);
    console.log(`::error title=${escape([command, ...args].join(" "))}::${escape(lines)}`);
  }
  process.exit(code ?? 1);
});
