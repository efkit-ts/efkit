#!/usr/bin/env node
import { fstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";

const mib = 1024 * 1024;
const mode = process.env.EFKIT_FIXTURE_MODE;
const argv = process.argv.slice(2);
const output = argv[argv.indexOf("--outDir") + 1];
const proto = argv.at(-1);
const block = (size, fill) => Buffer.alloc(size, fill).toString();

writeFileSync(
  process.env.EFKIT_FIXTURE_REPORT,
  JSON.stringify({
    argv,
    cwd: process.cwd(),
    pid: process.pid,
    fds: [0, 1, 2].map((fd) => {
      const { dev, ino } = fstatSync(fd);
      return `${dev}:${ino}`;
    }),
    marker: process.env.EFKIT_FIXTURE_MARKER,
  }),
);

switch (mode) {
  case "exit":
    process.stderr.write("install exploded\n");
    process.exitCode = 3;
    break;
  case "signal":
    process.kill(process.pid, "SIGTERM");
    break;
  case "gen-ok":
    mkdirSync(join(output, "pkg", "v1"), { recursive: true });
    writeFileSync(join(output, "index.ts"), readFileSync(proto, "utf8"));
    writeFileSync(join(output, "pkg", "v1", "thing.ts"), "export type Thing = string;\n");
    symlinkSync(join(output, "index.ts"), join(output, "link.ts"));
    break;
  case "gen-invalid":
    process.stderr.write(`invalid: ${readFileSync(proto, "utf8").toString()}`);
    process.exitCode = 1;
    break;
  case "gen-stdout":
    process.stdout.write(block(mib + 1, "o"));
    break;
  case "gen-stderr":
    process.stderr.write(block(mib + 1, "e"));
    break;
  case "gen-exact":
    process.stdout.write(block(mib, "o"));
    process.stderr.write(block(mib, "e"));
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, "thing.ts"), "export type Thing = string;\n");
    break;
  case "gen-empty":
    mkdirSync(output, { recursive: true });
    break;
  case "gen-flood":
    process.stdout.write(block(mib / 2, "o"));
    process.stderr.write(`${block(mib / 2, "e")}invalid\n`);
    process.exitCode = 1;
    break;
  case "gen-ready":
    createConnection(process.env.EFKIT_FIXTURE_SOCKET).on("connect", () => {
      setInterval(() => {}, 1000);
    });
    break;
}
