import { resolve } from "node:path";
import { API } from "tsrs/sync";
import { analyze } from "../../src/compiler/tsrs-analyzer.js";

const config = process.argv[2];
if (!config) {
  throw new Error("Missing UI fixture tsconfig");
}
const api = new API({ cwd: process.cwd() });
try {
  process.stdout.write(JSON.stringify([...analyze(api, resolve(config))]));
} finally {
  api.close();
}
