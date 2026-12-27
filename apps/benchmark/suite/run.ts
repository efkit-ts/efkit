import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { on, once } from "node:events";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Sample } from "./sampling.js";
import type { Cell, Runtime, TestSetId } from "./types.js";
import { report } from "./summary.js";
import { dimensions } from "./types.js";

type Result = { cell: Cell; sample: Sample; startupMs: number };
type RunnerMessage = { setId: TestSetId; results: Result[]; runtime: string };

async function runSet(
  setId: TestSetId,
  runtime: Runtime,
  verify: boolean,
): Promise<{ results: Result[]; runtime: string }> {
  const child = fork(
    fileURLToPath(new URL("./runner.js", import.meta.url)),
    [setId, ...(verify ? ["--verify"] : [])],
    {
      execPath: runtime === "bun" ? (process.env.BUN_BIN ?? "bun") : process.execPath,
      ...(runtime === "bun" && {
        execArgv: [
          "--tsconfig-override",
          fileURLToPath(new URL("../../tsconfig.json", import.meta.url)),
        ],
      }),
      env: { ...process.env, NODE_ENV: "production" },
    },
  );
  const exit = once(child, "exit");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 1_800_000);
  const messages = on(child, "message", { close: ["exit"] });
  try {
    const message = await messages.next();
    assert(!message.done, "Benchmark runner exited before sending its results");
    const result = message.value[0] as RunnerMessage;
    assert.equal(result.setId, setId, "Benchmark runner returned the wrong test set");
    const [code, signal] = await exit;
    assert.equal(code, 0, `Benchmark runner failed (${code ?? signal})`);
    return { results: result.results, runtime: result.runtime };
  } catch (error) {
    child.kill();
    throw new Error(`Benchmark runner failed for ${setId}`, { cause: error });
  } finally {
    clearTimeout(timeout);
    await messages.return?.();
  }
}

const verify = process.argv.includes("--verify");
assert(
  process.argv.slice(2).every((arg) => arg === "--verify"),
  "Supported option: --verify",
);
const results: Result[] = [];
const runtimes: Partial<Record<TestSetId, string>> = {};
for (const set of dimensions.sets) {
  const run = await runSet(set.id, set.runtime, verify);
  results.push(...run.results);
  runtimes[set.id] = run.runtime;
}
if (!verify) {
  await writeFile(new URL("../../REPORT.md", import.meta.url), report(results, runtimes));
}
