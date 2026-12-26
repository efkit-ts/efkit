import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { on, once } from "node:events";
import { fileURLToPath } from "node:url";
import type { WorkerMessage } from "../suite/worker.js";
import type { Cell } from "../suite/workload.js";
import { connect } from "../suite/client.js";
import { sampling } from "../suite/sampling.js";

const loadMs = Number(process.env.PROFILE_LOAD_MS ?? 10_000);
const lanes = Number(process.env.PROFILE_LANES ?? sampling.lanes);

// Drives one benchmark cell under a CPU profiler attached to the worker
// process, so the profile contains only server work. The handshake replays
// runner.ts: one audited call, then the context-audit pair, then raw load.
export async function profile(cell: Cell, label: string, profileDir: string) {
  const bun = cell.stack === "Efkit/Bun" || cell.stack === "Hono/Bun";
  const child = fork(
    fileURLToPath(new URL("../suite/worker.js", import.meta.url)),
    [JSON.stringify(cell), "--verify"],
    {
      execPath: bun ? (process.env.BUN_BIN ?? "bun") : process.execPath,
      env: { ...process.env, NODE_ENV: "production" },
      execArgv: [
        ...(bun
          ? ["--tsconfig-override", fileURLToPath(new URL("../../tsconfig.json", import.meta.url))]
          : []),
        "--cpu-prof",
        `--cpu-prof-dir=${profileDir}`,
        `--cpu-prof-name=${label}.cpuprofile`,
        "--cpu-prof-interval=250",
      ],
    },
  );
  const exit = once(child, "exit");
  const messages = on(child, "message", { close: ["exit"] });
  const next = async (): Promise<WorkerMessage> => {
    const message = await messages.next();
    assert(!message.done, "Benchmark worker exited before sending its result");
    return message.value[0] as WorkerMessage;
  };
  try {
    const ready = await next();
    assert("port" in ready, "Worker returned no port");
    const connections = [await connect(cell, ready.port)];
    try {
      await connections[0]!.call();
      child.send("audit");
      assert("verified" in (await next()));
      connections.push(await connect(cell, ready.port));
      await Promise.all([connections[0]!.call(), connections[1]!.call()]);
      child.send("context-audit");
      assert("verified" in (await next()));
      await Promise.all(
        Array.from({ length: lanes - connections.length }, async () => {
          connections.push(await connect(cell, ready.port));
        }),
      );
      const started = performance.now();
      let operations = 0;
      await Promise.all(
        connections.map(async ({ call }) => {
          while (performance.now() - started < loadMs) {
            await call();
            operations += 1;
          }
        }),
      );
      return { operations, seconds: (performance.now() - started) / 1000 };
    } finally {
      for (const lane of connections) {
        lane.close();
      }
      child.send("stop");
    }
  } finally {
    await exit;
    await messages.return?.();
  }
}

const cell = JSON.parse(process.argv[2]!) as Cell;
const result = await profile(cell, process.argv[3]!, process.argv[4]!);
console.log(
  `${process.argv[3]}: ${Math.round(result.operations / result.seconds)} ops/s over ${result.seconds.toFixed(1)}s (${result.operations} ops)`,
);
