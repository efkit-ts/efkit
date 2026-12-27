import { Agent, request as httpRequest } from "node:http";
import { gzipSync } from "node:zlib";
import type { LoadSample, StreamSample } from "./types.js";

export interface RawResponse {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: Buffer;
  readonly bytes: number;
}

export interface LoadResult {
  readonly operations: number;
  readonly durationMs: number;
  readonly latencies: readonly number[];
  readonly bytes: number;
  readonly status: number;
}

export interface RequestOptions {
  readonly accept?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

function send(
  port: number,
  path: string,
  options: RequestOptions & { readonly agent?: import("node:http").Agent } = {},
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path,
        method: "GET",
        agent: options.agent,
        headers: {
          accept: options.accept ?? "text/html,application/xhtml+xml",
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const body = Buffer.concat(chunks);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body,
            bytes: body.length,
          });
        });
        res.on("error", reject);
      },
    );
    req.setTimeout(options.timeoutMs ?? 10_000, () => {
      req.destroy(new Error(`Request timed out: ${path}`));
    });
    req.on("error", reject);
    req.end();
  });
}

export async function get(port: number, path: string, options: RequestOptions = {}) {
  return await send(port, path, options);
}

export function gzipBytes(body: Buffer): number {
  return gzipSync(body).length;
}

export interface StreamProbe {
  readonly status: number;
  readonly body: string;
  readonly firstChunk: string;
  readonly chunks: number;
  readonly firstByteMs: number;
  readonly shellMs: number;
  readonly completeMs: number;
  readonly shellBeforeLate: boolean;
  readonly bodyBytes: number;
}

export function streamProbe(
  port: number,
  path: string,
  options: RequestOptions = {},
): Promise<StreamProbe> {
  return new Promise((resolve, reject) => {
    const startedAt = performance.now();
    let firstChunkAt: number | undefined;
    let shellAt: number | undefined;
    let shellBeforeLate = false;
    let firstChunk = "";
    let chunks = 0;
    const parts: Buffer[] = [];
    let accumulated = "";
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path,
        method: "GET",
        headers: {
          accept: options.accept ?? "text/html,application/xhtml+xml",
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
        },
      },
      (res) => {
        res.on("data", (chunk: Buffer) => {
          chunks += 1;
          const now = performance.now() - startedAt;
          firstChunkAt ??= now;
          const text = chunk.toString("utf8");
          if (chunks === 1) {
            firstChunk = text;
          }
          accumulated += text;
          if (shellAt === undefined && accumulated.includes("shell")) {
            shellAt = now;
            shellBeforeLate = !accumulated.includes('class="late"');
          }
          parts.push(chunk);
        });
        res.on("end", () => {
          const completeMs = performance.now() - startedAt;
          const body = Buffer.concat(parts);
          resolve({
            status: res.statusCode ?? 0,
            body: body.toString("utf8"),
            firstChunk,
            chunks,
            firstByteMs: firstChunkAt ?? completeMs,
            shellMs: shellAt ?? completeMs,
            completeMs,
            shellBeforeLate,
            bodyBytes: body.length,
          });
        });
        res.on("error", reject);
      },
    );
    req.setTimeout(options.timeoutMs ?? 10_000, () => {
      req.destroy(new Error(`Stream request timed out: ${path}`));
    });
    req.on("error", reject);
    req.end();
  });
}

function runLanes(
  port: number,
  path: string,
  accept: string,
  concurrency: number,
  durationMs: number,
  record: boolean,
): Promise<LoadResult> {
  return new Promise((resolve, reject) => {
    const agent = new Agent({ keepAlive: true, maxSockets: concurrency });
    const startedAt = performance.now();
    const deadline = startedAt + durationMs;
    const latencies: number[] = [];
    let operations = 0;
    let bytes = 0;
    let status = 0;
    let failure: unknown;
    let active = concurrency;
    const lane = async () => {
      try {
        while (failure === undefined && performance.now() < deadline) {
          const requestStarted = performance.now();
          const response = await send(port, path, { accept, agent });
          const latency = performance.now() - requestStarted;
          if (response.status !== 200) {
            throw new Error(`Unexpected status ${response.status} for ${path}`);
          }
          if (record) {
            latencies.push(latency);
            bytes += response.bytes;
          }
          operations += 1;
          status = response.status;
        }
      } catch (error) {
        failure ??= error;
      } finally {
        active -= 1;
        if (active === 0) {
          agent.destroy();
          if (failure !== undefined) {
            reject(failure);
          } else {
            resolve({
              operations,
              durationMs: performance.now() - startedAt,
              latencies,
              bytes,
              status,
            });
          }
        }
      }
    };
    for (let index = 0; index < concurrency; index += 1) {
      void lane();
    }
  });
}

export async function loadSample(
  port: number,
  path: string,
  options: {
    readonly concurrency: number;
    readonly warmupMs: number;
    readonly durationMs: number;
    readonly accept?: string | undefined;
  },
): Promise<LoadResult> {
  const accept = options.accept ?? "text/html,application/xhtml+xml";
  await runLanes(port, path, accept, options.concurrency, options.warmupMs, false);
  return await runLanes(port, path, accept, options.concurrency, options.durationMs, true);
}

export function summarizeLoad(result: LoadResult, cpuSeconds: number, rssMb: number): LoadSample {
  const sorted = [...result.latencies].sort((a, b) => a - b);
  const percentile = (fraction: number) => {
    if (sorted.length === 0) {
      return 0;
    }
    const index = Math.min(sorted.length - 1, Math.floor(sorted.length * fraction));
    return sorted[index]!;
  };
  const totalLatency = sorted.reduce((sum, value) => sum + value, 0);
  const durationSeconds = result.durationMs / 1000;
  return {
    operations: result.operations,
    durationMs: result.durationMs,
    opsPerSecond: result.operations / durationSeconds,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    meanMs: sorted.length === 0 ? 0 : totalLatency / sorted.length,
    cpuMicrosPerOp: result.operations === 0 ? 0 : (cpuSeconds * 1_000_000) / result.operations,
    rssMb,
    bytes: result.operations === 0 ? 0 : result.bytes / result.operations,
  };
}

export function toStreamSample(probe: StreamProbe): StreamSample {
  return {
    firstByteMs: probe.firstByteMs,
    shellMs: probe.shellMs,
    completeMs: probe.completeMs,
    chunks: probe.chunks,
    bodyBytes: probe.bodyBytes,
    shellBeforeLate: probe.shellBeforeLate,
    bodyHasLate: probe.body.includes('class="late"') && probe.body.includes("ready"),
  };
}
