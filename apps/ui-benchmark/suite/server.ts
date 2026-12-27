import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import type { FrameworkSpec } from "./types.js";

interface Usage {
  readonly cpuSeconds: number;
  readonly rssMb: number;
}

export interface RunningServer {
  readonly spec: FrameworkSpec;
  readonly port: number;
  readonly pid: number;
  readonly startupMs: number;
  readonly logs: () => string;
  readonly usage: () => Usage;
  readonly stop: () => Promise<void>;
}

export async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function isReady(port: number, path: string): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      signal: AbortSignal.timeout(1000),
    });
    await response.body?.cancel();
    return response.status === 200;
  } catch {
    return false;
  }
}

export async function startServer(spec: FrameworkSpec, port: number): Promise<RunningServer> {
  const command = spec.start(port);
  const startedAt = performance.now();
  const child = spawn(command.command, command.args, {
    cwd: spec.dir,
    env: { ...process.env, NODE_ENV: "production", ...command.env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });
  let logs = "";
  const collect = (chunk: Buffer) => {
    logs = (logs + chunk.toString()).slice(-16_000);
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  let exited = false;
  let exitCode: number | null = null;
  child.once("exit", (code) => {
    exited = true;
    exitCode = code;
  });
  const pid = child.pid;
  if (!pid) {
    throw new Error(`${spec.id}: failed to spawn server: ${logs}`);
  }
  const deadline = startedAt + 25_000;
  try {
    while (performance.now() < deadline) {
      if (exited) {
        throw new Error(`${spec.id}: server exited with code ${exitCode}\n${logs}`);
      }
      if (await isReady(port, spec.readyPath)) {
        const startupMs = performance.now() - startedAt;
        return {
          spec,
          port,
          pid,
          startupMs,
          logs: () => logs,
          usage: () => readUsage(pid),
          stop: () => stopChild(child, pid),
        };
      }
      await sleep(10);
    }
    throw new Error(`${spec.id}: server did not become ready on port ${port}\n${logs}`);
  } catch (error) {
    await stopChild(child, pid);
    throw error;
  }
}

async function stopChild(child: ChildProcess, pid: number): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      if (process.platform !== "win32") {
        process.kill(-pid, signal);
      } else {
        child.kill(signal);
      }
    } catch {
      try {
        child.kill(signal);
      } catch {
        // already gone
      }
    }
  };
  signalGroup("SIGTERM");
  await Promise.race([
    new Promise<void>((resolve) => child.once("exit", () => resolve())),
    sleep(2000),
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    signalGroup("SIGKILL");
    await Promise.race([
      new Promise<void>((resolve) => child.once("exit", () => resolve())),
      sleep(1000),
    ]);
  }
}

function parseCpuTime(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  const [dayPart, rest] = trimmed.includes("-") ? trimmed.split("-") : [undefined, trimmed];
  const parts = rest!.split(":").map(Number);
  let seconds = 0;
  for (const part of parts) {
    seconds = seconds * 60 + part;
  }
  return (dayPart ? Number(dayPart) * 86400 : 0) + seconds;
}

interface ProcessRow {
  readonly pid: number;
  readonly ppid: number;
  readonly cpuSeconds: number;
  readonly rssKb: number;
}

function processTable(): ProcessRow[] {
  const output = execFileSync("ps", ["-axo", "pid=,ppid=,time=,rss="], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const rows: ProcessRow[] = [];
  for (const line of output.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s*$/.exec(line);
    if (!match) {
      continue;
    }
    rows.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      cpuSeconds: parseCpuTime(match[3]!),
      rssKb: Number(match[4]),
    });
  }
  return rows;
}

/** CPU seconds and resident memory of a server process and all its descendants. */
function readUsage(rootPid: number): Usage {
  const rows = processTable();
  const children = new Map<number, ProcessRow[]>();
  const byPid = new Map<number, ProcessRow>();
  for (const row of rows) {
    byPid.set(row.pid, row);
    const siblings = children.get(row.ppid);
    if (siblings) {
      siblings.push(row);
    } else {
      children.set(row.ppid, [row]);
    }
  }
  const root = byPid.get(rootPid);
  if (!root) {
    return { cpuSeconds: 0, rssMb: 0 };
  }
  const stack = [root];
  let cpuSeconds = 0;
  let rssKb = 0;
  while (stack.length > 0) {
    const row = stack.pop()!;
    cpuSeconds += row.cpuSeconds;
    rssKb += row.rssKb;
    for (const child of children.get(row.pid) ?? []) {
      stack.push(child);
    }
  }
  return { cpuSeconds, rssMb: rssKb / 1024 };
}

export async function measureWithUsage<T>(
  server: RunningServer,
  work: () => Promise<T>,
): Promise<{ value: T; cpuSeconds: number; rssMb: number }> {
  const before = server.usage();
  const value = await work();
  const after = server.usage();
  return {
    value,
    cpuSeconds: Math.max(0, after.cpuSeconds - before.cpuSeconds),
    rssMb: after.rssMb,
  };
}
