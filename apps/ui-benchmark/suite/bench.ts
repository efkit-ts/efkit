import type { Browser } from "playwright-core";
import type { FrameworkId, FrameworkResult, LoadSample, StreamSample } from "./types.js";
import { measureBrowserSamples } from "./browser.js";
import { workloads } from "./frameworks.js";
import { get, gzipBytes, loadSample, streamProbe, summarizeLoad, toStreamSample } from "./http.js";
import { measureWithUsage, type RunningServer } from "./server.js";

export interface BenchOptions {
  readonly rounds: number;
  readonly concurrency: number;
  readonly warmupMs: number;
  readonly durationMs: number;
  readonly browserRuns: number;
  readonly streamRuns: number;
}

export async function benchLoad(
  servers: ReadonlyMap<FrameworkId, RunningServer>,
  ids: readonly FrameworkId[],
  options: BenchOptions,
): Promise<{
  routes: Record<FrameworkId, Record<string, LoadSample[]>>;
  streaming: Record<FrameworkId, StreamSample[]>;
  responseBytes: Record<FrameworkId, Record<string, { raw: number; gzip: number }>>;
}> {
  const routes = Object.fromEntries(ids.map((id) => [id, {}])) as unknown as Record<
    FrameworkId,
    Record<string, LoadSample[]>
  >;
  const streaming = Object.fromEntries(ids.map((id) => [id, []])) as unknown as Record<
    FrameworkId,
    StreamSample[]
  >;
  const responseBytes = Object.fromEntries(ids.map((id) => [id, {}])) as unknown as Record<
    FrameworkId,
    Record<string, { raw: number; gzip: number }>
  >;

  for (const workload of workloads) {
    for (let round = 0; round < options.rounds; round += 1) {
      const ordered = [...ids];
      const shift = round % ordered.length;
      const rotated = [...ordered.slice(shift), ...ordered.slice(0, shift)];
      for (const id of rotated) {
        const server = servers.get(id);
        if (!server) {
          continue;
        }
        const measured = await measureWithUsage(server, () =>
          loadSample(server.port, workload.path, {
            concurrency: options.concurrency,
            warmupMs: options.warmupMs,
            durationMs: options.durationMs,
            accept: workload.accept,
          }),
        );
        const sample = summarizeLoad(measured.value, measured.cpuSeconds, measured.rssMb);
        (routes[id]![workload.id] ??= []).push(sample);
      }
    }
  }

  for (const id of ids) {
    const server = servers.get(id);
    if (!server) {
      continue;
    }
    for (const workload of workloads) {
      const response = await get(server.port, workload.path, { accept: workload.accept });
      responseBytes[id]![workload.id] = {
        raw: response.bytes,
        gzip: gzipBytes(response.body),
      };
    }
    for (let run = 0; run < options.streamRuns; run += 1) {
      const probe = await streamProbe(server.port, "/stream");
      streaming[id]!.push(toStreamSample(probe));
    }
  }

  return { routes, streaming, responseBytes };
}

export async function benchBrowser(
  browser: Browser,
  servers: ReadonlyMap<FrameworkId, RunningServer>,
  ids: readonly FrameworkId[],
  options: BenchOptions,
): Promise<Record<FrameworkId, FrameworkResult["browser"]>> {
  const browserMetrics = {} as Record<FrameworkId, FrameworkResult["browser"]>;
  for (const id of ids) {
    const server = servers.get(id);
    if (!server) {
      continue;
    }
    browserMetrics[id] = await measureBrowserSamples(browser, server.port, options.browserRuns);
  }
  return browserMetrics;
}
