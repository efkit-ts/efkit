import type { ChildProcess } from "node:child_process";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { on, once } from "node:events";
import { fileURLToPath } from "node:url";
import type { Sample } from "./sampling.js";
import type { Cell, TestSetId } from "./types.js";
import type { WorkerMessage } from "./worker.js";
import { connect } from "./client.js";
import { eventBatches } from "./event-batch.js";
import { sampling } from "./sampling.js";
import { dimensions } from "./types.js";

type Result = { cell: Cell; sample: Sample; startupMs: number };
type Group = { cells: readonly Cell[] };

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
    lanes.push(await connect(cell, port));
    await Promise.all([lanes[0]!.call(), lanes[1]!.call()]);
    child.send("context-audit");
    assert("verified" in (await next()));
    if (verify) {
      await lanes[0]!.auditHttp?.();
      return;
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

async function runCell(cell: Cell, verify: boolean): Promise<Result | undefined> {
  const bun = "bun" in process.versions;
  const forkedAt = performance.now();
  const child = fork(
    fileURLToPath(new URL("./worker.js", import.meta.url)),
    [JSON.stringify(cell), ...(verify ? ["--verify"] : [])],
    {
      ...(bun && {
        execArgv: [
          "--tsconfig-override",
          fileURLToPath(new URL("../../tsconfig.json", import.meta.url)),
        ],
      }),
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
    assert("port" in ready, "Worker returned no port");
    const startupMs = performance.now() - forkedAt;
    const sample = await network(child, next, cell, ready.port, verify);
    const [code, signal] = await exit;
    assert.equal(code, 0, `Benchmark worker failed (${code ?? signal})`);
    if (!verify) {
      assert(sample, "Worker returned no sample");
      return { cell, sample, startupMs };
    }
    return undefined;
  } catch (error) {
    child.kill();
    const label = cell.events
      ? `${cell.stack} / ${cell.profile} / events=${cell.events.count}/${cell.events.mix}`
      : `${cell.stack} / ${cell.profile}`;
    throw new Error(label, { cause: error });
  } finally {
    clearTimeout(timeout);
    await messages.return?.();
  }
}

function groups(setId: TestSetId): readonly Group[] {
  const set = dimensions.sets.find((candidate) => candidate.id === setId);
  assert(set, `Unknown test set ${setId}`);
  const batches = new Map<string, Cell[]>();
  for (const cell of eventBatches.cells) {
    if (!set.stacks.includes(cell.stack)) {
      continue;
    }
    const key = `${cell.events!.count}/${cell.events!.mix}`;
    const group = batches.get(key) ?? [];
    group.push(cell);
    batches.set(key, group);
  }
  return [
    ...dimensions.profiles.map((profile) => ({
      cells: set.stacks.map((stack) => ({ stack, profile })),
    })),
    ...[...batches.values()].map((cells) => ({ cells })),
  ];
}

const setId = process.argv[2] as TestSetId;
const verify = process.argv.includes("--verify");
assert(
  process.argv.slice(3).every((arg) => arg === "--verify"),
  "Supported option: --verify",
);
assert(
  dimensions.sets.some((set) => set.id === setId),
  "Expected a test set id: node or bun",
);
const results: Result[] = [];
const allGroups = groups(setId);
for (let round = 0; round < (verify ? 1 : sampling.rounds); round += 1) {
  for (let index = 0; index < allGroups.length; index += 1) {
    const group = allGroups[(index + round) % allGroups.length]!;
    for (let position = 0; position < group.cells.length; position += 1) {
      const cell = group.cells[(position + round) % group.cells.length]!;
      const result = await runCell(cell, verify);
      if (result) {
        results.push(result);
      }
      const label = cell.events
        ? `${cell.stack} / ${cell.profile} / events=${cell.events.count}/${cell.events.mix}`
        : `${cell.stack} / ${cell.profile}`;
      process.stdout.write(
        `${round + 1} ${setId} / ${label}: ${result ? `${Math.round(result.sample.opsPerSecond)} ops/s` : "verified"}\n`,
      );
    }
  }
}

if (typeof process.send === "function") {
  await new Promise<void>((resolve, reject) => {
    process.send!(
      {
        setId,
        results,
        runtime: process.versions.bun ?? process.versions.node,
      },
      (error) => (error ? reject(error) : resolve()),
    );
  });
}
