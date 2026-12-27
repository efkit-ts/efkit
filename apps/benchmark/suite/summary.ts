import assert from "node:assert/strict";
import { availableParallelism, cpus, release } from "node:os";
import type { Sample } from "./sampling.js";
import type { EventMix, Stack, TestSet, TestSetId } from "./types.js";
import type { Cell } from "./workload.js";
import { sampling } from "./sampling.js";
import { dimensions } from "./types.js";

type Result = { cell: Cell; sample: Sample; startupMs: number };
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  assert.equal(sorted.length, sampling.rounds);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function setOf(stack: Stack): TestSet {
  const set = dimensions.sets.find((candidate) => candidate.stacks.includes(stack));
  assert(set, `Unknown stack ${stack}`);
  return set;
}

function startupSummary(results: readonly Result[], cell: Pick<Cell, "stack" | "profile">) {
  const samples = results
    .filter(
      ({ cell: actual }) =>
        actual.events === undefined &&
        actual.profile === cell.profile &&
        actual.stack === cell.stack,
    )
    .map(({ startupMs }) => startupMs);
  return {
    stack: cell.stack,
    row: [
      cell.profile,
      cell.stack,
      median(samples).toFixed(1),
      `${Math.min(...samples).toFixed(1)}-${Math.max(...samples).toFixed(1)}`,
    ].join(" | "),
  };
}

function summarize(results: readonly Result[], cell: Pick<Cell, "stack" | "profile">) {
  const samples = results
    .filter(
      ({ cell: actual }) =>
        actual.events === undefined &&
        actual.profile === cell.profile &&
        actual.stack === cell.stack,
    )
    .map(({ sample }) => sample);
  const rates = samples.map(({ opsPerSecond }) => opsPerSecond);
  return {
    stack: cell.stack,
    rate: median(rates),
    row: [
      cell.profile,
      cell.stack,
      whole.format(median(rates)),
      `${whole.format(Math.min(...rates))}-${whole.format(Math.max(...rates))}`,
      median(samples.map(({ medianMs }) => medianMs)).toFixed(3),
      median(samples.map(({ p99Ms }) => p99Ms)).toFixed(3),
      median(samples.map(({ cpuPerOpMicros }) => cpuPerOpMicros)).toFixed(2),
      samples.map(({ operations }) => whole.format(operations)).join(" / "),
    ].join(" | "),
  };
}

function compareRates(rates: readonly number[]) {
  const fastest = Math.max(...rates);
  return rates
    .map((rate) => {
      const formatted = whole.format(rate);
      if (rate === fastest) {
        return `**${formatted} (baseline)**`;
      }
      const gap = ((fastest - rate) / fastest) * 100;
      const behind = gap < 0.01 ? "<0.01% below" : `-${gap.toFixed(2)}%`;
      return `${formatted} (${behind})`;
    })
    .join(" | ");
}

function batchRate(results: readonly Result[], stack: Stack, count: number, mix: EventMix) {
  const samples = results
    .filter(
      ({ cell: actual }) =>
        actual.events?.count === count && actual.events?.mix === mix && actual.stack === stack,
    )
    .map(({ sample }) => sample.opsPerSecond);
  return samples.length ? median(samples) : undefined;
}

export function report(results: readonly Result[], runtimes: Partial<Record<TestSetId, string>>) {
  const labelled = results.filter(({ cell }) => cell.events === undefined);
  const batches = results.filter(({ cell }) => cell.events !== undefined);
  assert(labelled.length > 0, "No labelled benchmark results");
  assert(batches.length > 0, "No event-count benchmark results");
  const cellCount = (labelled.length + batches.length) / sampling.rounds;

  const sections = dimensions.sets
    .map((set, index) => {
      const groups = dimensions.profiles.map((profile) => ({
        profile,
        summaries: set.stacks.map((stack) => summarize(labelled, { stack, profile })),
      }));
      const batchKeys = [
        ...new Set(
          batches
            .filter(({ cell }) => setOf(cell.stack).id === set.id)
            .map(({ cell }) => `${cell.events!.count}:${cell.events!.mix}`),
        ),
      ].map((key) => {
        const [count, mix] = key.split(":");
        return { count: Number(count), mix: mix as EventMix };
      });
      const stackHeaders = set.stacks.map((stack) => `${stack} (ops/s)`).join(" | ");
      const stackAlign = set.stacks.map(() => "---:").join(" | ");
      return `## Test set ${index + 1}: ${set.id === "node" ? "Node.js" : "Bun"} — ${set.title}

### Median throughput at a glance

| Profile | ${stackHeaders} |
| --- | ${stackAlign} |
${groups
  .map(
    ({ profile, summaries }) =>
      `| ${profile} | ${compareRates(summaries.map(({ rate }) => rate))} |`,
  )
  .join("\n")}

### Per-cell detail

| Profile | Stack | Median ops/s | Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
${groups.flatMap(({ summaries }) => summaries.map(({ row }) => `| ${row} |`)).join("\n")}

### Cold startup

| Profile | Stack | Median startup ms | Range ms |
| --- | --- | ---: | ---: |
${groups
  .flatMap(({ profile }) => set.stacks.map((stack) => startupSummary(labelled, { stack, profile })))
  .map(({ row }) => `| ${row} |`)
  .join("\n")}

### Event-count batches (Bare)

| Count/Mix | ${stackHeaders} |
| --- | ${stackAlign} |
${batchKeys
  .map(({ count, mix }) => {
    const rates = set.stacks
      .map((stack) => batchRate(results, stack, count, mix))
      .filter((rate): rate is number => rate !== undefined);
    return `| ${count}/${mix} | ${compareRates(rates)} |`;
  })
  .join("\n")}
`;
    })
    .join("\n");

  return `# Efkit vs. NestJS/Fastify and Hono: HTTP dispatch benchmark

Run on ${new Date().toISOString().slice(0, 10)} with Node ${runtimes.node ?? process.version} and Bun ${runtimes.bun ?? "unknown"} on
${process.platform} ${release()} (${process.arch}, ${cpus()[0]?.model}, ${availableParallelism()} logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction and the [baseline feature comparison](../../docs/performance/baseline.md) for candidate parity.

## What ran

- **Test sets:** Node.js compares Efkit/uWebSockets.js with NestJS/Fastify; Bun compares Efkit with Hono. Each set runs the same HTTP workload and audits on its runtime.
- **Bare:** no workload middleware. The parity scopes below stay enabled. HTTP sends no request body.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each), with a JSON request body up to 1 MiB.
- **Request scope:** Efkit uses native Effect lifecycle scopes; Nest uses \`nestjs-cls\` (\`ClsModule\`); Hono uses its \`contextStorage()\` AsyncLocalStorage middleware with a per-request context and \`DisposableStack\`. One operation scope per request carries an isolated ID, timestamp, store and disposable resources. Two overlapping audit requests verify distinct IDs and stores, context propagation across an asynchronous boundary, and resource cleanup before completion.
- **HTTP matching and query parsing:** case-sensitive routing with significant trailing slashes and the query \`trial=benchmark\`. Efkit configures \`HttpRouter.RouterConfig\`; Nest/Fastify and Hono use their framework defaults with strict trailing-slash matching.
- **HTTP body and response:** Bare sends no body and does not parse one; Middleware parses JSON up to 1 MiB with no shape constraints, returning 400 for invalid JSON and 413 above the limit. Every stack returns HTTP 200 with a JSON reply. No application logging, validation schemas, auth, compression, CORS, or business logic were added.
- Every sample audits one real operation before warm-up: input, exact order and number of hooks, query, response status and body. The audit is off during measurement. Each of the ${cellCount} cells ran ${sampling.rounds} ${sampling.rounds === 1 ? "time" : "times"} in rotating order, one cell at a time, with ${sampling.warmupMs} ms warm-up and ${sampling.measureMs} ms measured per sample.
- ${sampling.lanes} closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections on loopback. Network clients and servers run in separate processes using the runtime under test (Node's \`node:http\` client or Bun's \`fetch\`). Server CPU per operation is the worker process's busy CPU (user + system) from the start of warm-up to the end of the measured window, divided by completed operations; it separates server cost from client and loopback load but still includes idle-time bookkeeping between requests.
- Throughput uses each round's actual elapsed time, including in-flight completion. p50 and p99 are medians of the per-round latency percentiles, not pooled percentiles. Latency includes the client/transport where applicable. Open-loop queueing and dependency acquisition are not measured. Cold startup is the elapsed time from spawning a worker process to receiving its listening-port message, including runtime startup, module loading, app construction and server bind; it is reported separately from the throughput window. The rate range is min-max over the rounds, not a confidence interval; don't treat small or overlapping differences as wins.

${sections}`;
}
