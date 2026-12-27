import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FrameworkId, FrameworkResult, SuiteOptions } from "./types.js";
import { benchBrowser, benchLoad } from "./bench.js";
import { launchBrowser } from "./browser.js";
import { buildFrameworks, readBuildMetrics } from "./build.js";
import { allFrameworkIds, frameworkById } from "./frameworks.js";
import { renderReport } from "./report.js";
import { freePort, startServer, type RunningServer } from "./server.js";
import { verifyBrowser, verifyServer } from "./verify.js";

const appRoot = fileURLToPath(new URL("../..", import.meta.url));

const args = process.argv.slice(2);
const hasFlag = (flag: string) => args.includes(flag);
const valueOf = (name: string) => {
  const prefix = `--${name}=`;
  const found = args.find((arg) => arg.startsWith(prefix));
  return found?.slice(prefix.length);
};

const verifyFlag = hasFlag("--verify");
const benchFlag = hasFlag("--bench") || !verifyFlag;
const buildFlag = hasFlag("--build");
const requested = valueOf("frameworks")
  ?.split(",")
  .map((value) => value.trim())
  .filter(Boolean) as FrameworkId[] | undefined;
const ids = requested && requested.length > 0 ? requested : allFrameworkIds;
for (const id of ids) {
  frameworkById(id);
}

const options: SuiteOptions = {
  frameworks: ids,
  verify: verifyFlag || !benchFlag,
  bench: benchFlag,
  build: buildFlag,
  rounds: Number(valueOf("rounds") ?? 3),
  concurrency: Number(valueOf("concurrency") ?? 8),
  warmupMs: Number(valueOf("warmup") ?? 300),
  durationMs: Number(valueOf("duration") ?? 1000),
  browserRuns: Number(valueOf("browser-runs") ?? 5),
  streamRuns: Number(valueOf("stream-runs") ?? 5),
};

if (options.build) {
  buildFrameworks(ids);
}

const buildMetrics = readBuildMetrics();
const results = new Map<FrameworkId, FrameworkResult>();
for (const id of ids) {
  const spec = frameworkById(id);
  results.set(id, {
    id,
    label: spec.label,
    version: spec.version,
    features: [],
    routes: {},
    streaming: [],
    browser: [],
    responseBytes: {},
    startupMs: 0,
    buildMs: buildMetrics[id],
  });
}

const servers = new Map<FrameworkId, RunningServer>();
const startupTimes = new Map<FrameworkId, number>();
let browser: Awaited<ReturnType<typeof launchBrowser>> | undefined;

try {
  if (options.verify || options.bench) {
    browser = await launchBrowser();
  }
  for (const id of ids) {
    const spec = frameworkById(id);
    process.stdout.write(`Starting ${spec.label}... `);
    try {
      const samples: number[] = [];
      let server: RunningServer | undefined;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const port = await freePort();
        const started = await startServer(spec, port);
        samples.push(started.startupMs);
        if (attempt < 2) {
          await started.stop();
        } else {
          server = started;
        }
      }
      if (!server) {
        throw new Error("server did not start");
      }
      samples.sort((a, b) => a - b);
      const startupMs = samples[1]!;
      servers.set(id, server);
      startupTimes.set(id, startupMs);
      process.stdout.write(`ready on ${server.port} in ${startupMs.toFixed(0)} ms\n`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      process.stdout.write(`FAILED\n${message}\n`);
      const current = results.get(id)!;
      results.set(id, { ...current, error: message });
    }
  }

  if (options.verify) {
    for (const id of ids) {
      const server = servers.get(id);
      if (!server) {
        continue;
      }
      const current = results.get(id)!;
      const features = await verifyServer(server);
      if (browser) {
        features.push(...(await verifyBrowser(browser, server)));
      }
      results.set(id, { ...current, features });
      const passed = features.filter((feature) => feature.pass).length;
      console.log(`Verified ${current.label}: ${passed}/${features.length} checks passed`);
      for (const feature of features) {
        if (!feature.pass) {
          console.log(`  FAIL ${feature.name}: ${feature.detail}`);
        }
      }
    }
  }

  if (options.bench) {
    const activeIds = ids.filter((id) => servers.has(id));
    if (activeIds.length === 0) {
      throw new Error("No framework server started for benchmarking");
    }
    console.log(
      `Benchmarking ${activeIds.length} frameworks: ${options.rounds} rounds, concurrency ${options.concurrency}, ${options.warmupMs} ms warmup, ${options.durationMs} ms window`,
    );
    const load = await benchLoad(servers, activeIds, options);
    if (browser) {
      console.log(`Collecting browser metrics (${options.browserRuns} runs per framework)...`);
    }
    const browserMetrics: Record<FrameworkId, FrameworkResult["browser"]> = browser
      ? await benchBrowser(browser, servers, activeIds, options)
      : ({} as Record<FrameworkId, FrameworkResult["browser"]>);
    for (const id of activeIds) {
      const current = results.get(id)!;
      results.set(id, {
        ...current,
        routes: load.routes[id] ?? {},
        streaming: load.streaming[id] ?? [],
        responseBytes: load.responseBytes[id] ?? {},
        browser: browserMetrics[id] ?? [],
      });
    }
  }
} finally {
  await browser?.close();
  await Promise.all([...servers.values()].map((server) => server.stop()));
}

const finalResults = ids.map((id) => {
  const result = results.get(id)!;
  const startupMs = startupTimes.get(id) ?? result.startupMs;
  return { ...result, startupMs };
});

if (options.bench) {
  const report = renderReport(finalResults, options);
  await writeFile(join(appRoot, "REPORT.md"), report);
  await writeFile(
    join(appRoot, "results.json"),
    `${JSON.stringify({ generatedAt: new Date().toISOString(), options, results: finalResults }, null, 2)}\n`,
  );
  console.log(`Wrote ${join(appRoot, "REPORT.md")}`);
}

if (options.verify) {
  const failed = finalResults.filter(
    (result) => result.error || result.features.some((feature) => !feature.pass),
  );
  if (failed.length > 0) {
    console.error(
      `Feature verification failed for: ${failed.map((result) => result.label).join(", ")}`,
    );
    process.exitCode = 1;
  } else {
    console.log("All feature parity checks passed.");
  }
}
