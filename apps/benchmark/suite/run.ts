import type { ChildProcess } from "node:child_process";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { on, once } from "node:events";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Sample } from "./sampling.js";
import type { WorkerMessage } from "./worker.js";
import type { Cell } from "./workload.js";
import { connect } from "./client.js";
import { diBatches } from "./di-batch.js";
import { eventBatches } from "./event-batch.js";
import { sampling } from "./sampling.js";
import { report } from "./summary.js";
import { workload } from "./workload.js";

async function network(
  child: ChildProcess,
  next: () => Promise<WorkerMessage>,
  cell: Cell,
  port: number,
  verify: boolean,
) {
  const lanes = [await connect(cell, port)];
  try {
    await lanes[0]!.call();
    child.send("audit");
    assert("verified" in (await next()));
    if (cell.transport !== "gRPC") {
      lanes.push(await connect(cell, port));
    }
    await Promise.all([lanes[0]!.call(), (lanes[1] ?? lanes[0]!).call()]);
    child.send("context-audit");
    assert("verified" in (await next()));
    if (verify) {
      await lanes[0]!.auditHttp?.();
      return;
    }
    if (cell.transport === "gRPC") {
      return await measureNetwork(
        child,
        next,
        Array.from({ length: sampling.lanes }, () => lanes[0]!.call),
      );
    }
    await Promise.all(
      Array.from({ length: sampling.lanes - lanes.length }, async () => {
        lanes.push(await connect(cell, port));
      }),
    );
    return await measureNetwork(
      child,
      next,
      lanes.map(({ call }) => call),
    );
  } finally {
    for (const lane of lanes) {
      lane.close();
    }
    child.send("stop");
  }
}

/** Delimit the timed window for the worker so it can report CPU per operation (item 2a). */
async function measureNetwork(
  child: ChildProcess,
  next: () => Promise<WorkerMessage>,
  calls: readonly (() => Promise<void>)[],
) {
  child.send("measure-start");
  const sample = await sampling.measure(calls);
  child.send("measure-end");
  const cpu = await next();
  assert("cpuMicros" in cpu, "Worker returned no CPU sample");
  return { ...sample, cpuPerOpMicros: cpu.cpuMicros / sample.operations } satisfies Sample;
}

const rate = (sample: Sample | undefined) =>
  sample ? `${Math.round(sample.opsPerSecond)} ops/s` : "verified";

async function runCell(cell: Cell, verify: boolean): Promise<Sample | undefined> {
  const child = fork(
    fileURLToPath(new URL("./worker.js", import.meta.url)),
    [JSON.stringify(cell), ...(verify ? ["--verify"] : [])],
    {
      env: { ...process.env, NODE_ENV: "production" },
    },
  );
  const exit = once(child, "exit");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 30_000);
  const messages = on(child, "message", { close: ["exit"] });
  const next = async (): Promise<WorkerMessage> => {
    const message = await messages.next();
    assert(!message.done, "Benchmark worker exited before sending its result");
    return message.value[0] as WorkerMessage;
  };
  try {
    const ready = await next();
    let sample: Sample | undefined;
    if ("port" in ready) {
      sample = await network(child, next, cell, ready.port, verify);
    } else if ("sample" in ready) {
      sample = ready.sample;
    }
    const [code, signal] = await exit;
    assert.equal(code, 0, `Benchmark worker failed (${code ?? signal})`);
    if (!verify) {
      assert(sample, "Worker returned no sample");
    }
    return sample;
  } catch (error) {
    child.kill();
    throw new Error(`${cell.transport} / ${cell.profile} / ${cell.stack}`, { cause: error });
  } finally {
    clearTimeout(timeout);
    await messages.return?.();
  }
}

const groups = workload.transports.flatMap((transport) =>
  workload.profiles.map((profile) => ({ transport, profile })),
);
const verify = process.argv.includes("--verify");
assert(
  process.argv.slice(2).every((arg) => arg === "--verify"),
  "Supported option: --verify",
);
const results: { cell: Cell; sample: Sample }[] = [];
for (let round = 0; round < (verify ? 1 : sampling.rounds); round++) {
  for (let group = 0; group < groups.length; group++) {
    const selected = groups[(group + round * 4) % groups.length]!;
    for (let family = 0; family < workload.stacks.length; family++) {
      const stack = workload.stacks[(family + group + round) % workload.stacks.length]!;
      const cell = { ...selected, stack };
      const sample = await runCell(cell, verify);
      if (sample) {
        results.push({ cell, sample });
      }
      process.stdout.write(
        `${round + 1} ${cell.transport} / ${cell.profile} / ${stack}: ${rate(sample)}\n`,
      );
    }
  }
  // Event-count batches: all stacks, Bare profile, labeled cells.
  for (let index = 0; index < eventBatches.cells.length; index += 1) {
    const cell = eventBatches.cells[(index + round * 3) % eventBatches.cells.length]!;
    const sample = await runCell(cell, verify);
    if (sample) {
      results.push({ cell, sample });
    }
    process.stdout.write(
      `${round + 1} ${cell.transport} / ${cell.profile} / ${cell.stack} / events=${cell.events?.count}/${cell.events?.mix}: ${rate(sample)}\n`,
    );
  }
  // DI-only batches: labeled cells, no transport.
  for (let index = 0; index < diBatches.cells.length; index += 1) {
    const cell = diBatches.cells[(index + round * 2) % diBatches.cells.length]!;
    const sample = await runCell(cell, verify);
    if (sample) {
      results.push({ cell, sample });
    }
    process.stdout.write(
      `${round + 1} ${cell.stack} / di=${cell.di?.singletons}/${cell.di?.scoped}: ${rate(sample)}\n`,
    );
  }
}

if (!verify) {
  await writeFile(new URL("../../REPORT.md", import.meta.url), report(results));
}
