import { readFileSync } from "node:fs";

const runs = JSON.parse(readFileSync(process.env.MOCK_CI_RUNS, "utf8"));
globalThis.fetch = async () =>
  new Response(JSON.stringify({ workflow_runs: runs }), { status: 200 });
