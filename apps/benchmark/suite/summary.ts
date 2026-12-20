import assert from "node:assert/strict";
import { availableParallelism, cpus, release } from "node:os";
import type { Sample } from "./sampling.js";
import type { EventMix, Stack, Transport } from "./types.js";
import type { Cell } from "./workload.js";
import { sampling } from "./sampling.js";
import { dimensions } from "./types.js";
import { workload } from "./workload.js";

type Result = { cell: Cell; sample: Sample };
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  assert.equal(sorted.length, sampling.rounds);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function summarize(results: readonly Result[], cell: Cell) {
  const samples = results
    .filter(
      ({ cell: actual }) =>
        actual.transport === cell.transport &&
        actual.profile === cell.profile &&
        actual.stack === cell.stack,
    )
    .map(({ sample }) => sample);
  const rates = samples.map(({ opsPerSecond }) => opsPerSecond);
  return {
    stack: cell.stack,
    rate: median(rates),
    row: [
      cell.transport,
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

export function report(results: readonly Result[]) {
  const labelled = results.filter(({ cell }) => cell.events === undefined && cell.di === undefined);
  const batches = results.filter(({ cell }) => cell.events !== undefined);
  const diResults = results.filter(({ cell }) => cell.di !== undefined);
  const groups = workload.transports.flatMap((transport) =>
    workload.profiles.map((profile) => ({
      transport,
      profile,
      summaries: workload.stacks.map((stack) => summarize(labelled, { transport, profile, stack })),
    })),
  );
  assert.equal(labelled.length, groups.length * workload.stacks.length * sampling.rounds);
  const batchRate = (transport: Transport, count: number, mix: EventMix, stack: Stack) => {
    const samples = batches
      .filter(
        ({ cell: actual }) =>
          actual.events?.count === count &&
          actual.events?.mix === mix &&
          actual.transport === transport &&
          actual.stack === stack,
      )
      .map(({ sample }) => sample.opsPerSecond);
    return samples.length ? median(samples) : undefined;
  };
  const batchRow = (transport: Transport, count: number, mix: EventMix) => {
    const rates = dimensions.stacks
      .map((stack) => batchRate(transport, count, mix, stack))
      .filter((rate): rate is number => rate !== undefined);
    if (!rates.length) {
      return undefined;
    }
    return [transport, `${count}/${mix}`, compareRates(rates)].join(" | ");
  };
  const batchRows = [
    ...new Set(
      batches.map(({ cell }) => `${cell.transport}:${cell.events?.count}:${cell.events?.mix}`),
    ),
  ]
    .map((key) => {
      const [transport, count, mix] = key.split(":");
      return batchRow(transport as Transport, Number(count), mix as EventMix);
    })
    .filter((row): row is string => row !== undefined);
  const sameDi = (left: Cell, right: Cell) =>
    left.di?.singletons === right.di?.singletons &&
    left.di?.scoped === right.di?.scoped &&
    left.stack === right.stack;
  const diRow = ({ cell }: Result) => {
    const samples = diResults
      .filter((result) => sameDi(result.cell, cell))
      .map(({ sample }) => sample);
    const rate = median(samples.map(({ opsPerSecond }) => opsPerSecond));
    // Efkit resolves its N singletons; Nest also resolves the M REQUEST-scoped
    // providers, so ns/resolve divides by each stack's actual resolve count.
    const resolves =
      cell.stack === "Efkit/uWS" ? cell.di!.singletons : cell.di!.singletons + cell.di!.scoped;
    return [
      `di=${cell.di!.singletons}/${cell.di!.scoped}`,
      cell.stack,
      whole.format(rate),
      `${whole.format(Math.min(...samples.map(({ opsPerSecond }) => opsPerSecond)))}-${whole.format(Math.max(...samples.map(({ opsPerSecond }) => opsPerSecond)))}`,
      median(samples.map(({ medianMs }) => medianMs)).toFixed(3),
      median(samples.map(({ p99Ms }) => p99Ms)).toFixed(3),
      median(samples.map(({ cpuPerOpMicros }) => cpuPerOpMicros)).toFixed(2),
      resolves > 0 ? (1e9 / rate / resolves).toFixed(0) : "scope only",
      samples.map(({ operations }) => whole.format(operations)).join(" / "),
    ].join(" | ");
  };
  const diRows = diResults
    .filter(
      (result, index) => diResults.findIndex((other) => sameDi(other.cell, result.cell)) === index,
    )
    .map(diRow);
  return `# Efkit vs. NestJS: transport dispatch benchmark

Run on ${new Date().toISOString().slice(0, 10)} with Node ${process.version} on
${process.platform} ${release()} (${process.arch}, ${cpus()[0]?.model}, ${availableParallelism()} logical CPUs available).
Versions are pinned in the lockfile. See the [benchmark guide](./README.md) for reproduction.

## What ran

- **Bare:** no workload middleware and no DI lookups. The parity scopes below stay enabled. HTTP sends no request body; gRPC protobuf and WebSocket/messaging JSON are required wire codecs.
- **Middleware:** 48 independent no-op handlers across guard/validate/result (16 each) or validate/result for WebSocket and Messaging (24 each).
- **DI:** 6 no-op handlers across the same stages, plus 128 distinct singleton token lookups in the application handler on every operation. This times runtime lookup, not constructor injection, service construction, or request-scoped providers.
- Across all transports, Efkit uses native Effect lifecycle scopes and Nest uses \`nestjs-cls\` (\`ClsModule\`), isolated stores, IDs, timestamps, and disposable stacks. HTTP and gRPC use one application scope. WebSocket and Messaging run the flat topology: one admitted operation per frame/record with no enclosing delivery scope — a documented topology change, audited as such. Nest keeps its nested CLS scopes (connection \u2192 message), and its audit still asserts that nesting. On both stacks, two overlapping audit operations verify scope topology, context isolation and propagation across an asynchronous boundary, and handler cleanup before completion. See the [parity guide](./README.md#feature-parity) for remaining differences.
- HTTP uses the same case-sensitive routing with significant trailing slashes and one parsed query string. Loaded HTTP uses each stack's JSON parser with a 1 MiB limit and no shape constraints. All three send HTTP 200 with a JSON reply. Efkit skips its duplicate response-stage check; native response checks remain. No application logging, validation schemas, auth, compression, or business logic were added.
- Nest/Fastify and Nest/Express use the same Nest \`ws\` adapter, \`grpc-js\` server, or in-memory custom transport outside HTTP. Those rows are independent repeats with different application configurations, not performance comparisons between Fastify and Express as non-HTTP transports. Efkit uses uWS for HTTP/WebSocket, \`grpc-js\` for gRPC and its in-memory adapter for Messaging.
- Every sample audits one real operation before warm-up: the input, exact order and number of hooks, token identity, and response or completed mock delivery. The audit is off during measurement. Each of the ${groups.length * workload.stacks.length} cells ran ${sampling.rounds} times in rotating order, one cell at a time, with ${sampling.warmupMs} ms warm-up and ${sampling.measureMs} ms measured per sample.
- ${sampling.lanes} closed-loop lanes, at most one operation per lane: HTTP/1.1 keep-alive connections, persistent WebSockets, and unary calls on a shared gRPC channel. Network clients and servers run in separate processes on loopback. Messaging measures in-process delivery from raw JSON bytes through dispatch completion; there is no broker, network, reply, retry, or publication.

## Median throughput at a glance

Higher is better. These are synthetic workloads, not estimates of application capacity.
The highest median throughput in each row is the baseline. Percentages show how
far each other stack falls below it (\`(stack - baseline) / baseline × 100\`).

| Transport | Profile | Efkit/uWS (ops/s) | Nest/Fastify (ops/s) | Nest/Express (ops/s) |
| --- | --- | ---: | ---: | ---: |
${groups
  .map(
    ({ transport, profile, summaries }) =>
      `| ${transport} | ${profile} | ${compareRates(summaries.map(({ rate }) => rate))} |`,
  )
  .join("\n")}

## Per-cell detail

Throughput uses each round's actual elapsed time, including in-flight completion.
p50 and p99 are medians of the per-round latency percentiles, not pooled percentiles.
Latency includes the client/transport where applicable. Open-loop queueing,
startup, and dependency acquisition are not measured. Server CPU per operation
is the worker process's busy CPU (user + system) from the start of warm-up to
the end of the measured window, divided by the operations completed in the
measured window; it separates server cost from client and loopback load but
still includes idle-time bookkeeping between requests.
The rate range is min-max over three rounds, not a confidence interval. Don't treat small or overlapping differences as wins.
HTTP Bare omits parsing; subtracting it from a loaded HTTP result does not isolate middleware or DI.
The middleware and DI profiles also differ in hook count, so they do not isolate the cost of a token lookup.

| Transport | Profile | Stack | Median ops/s | Range ops/s | p50 ms | p99 ms | Server CPU µs/op | Completed operations per round |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
${groups.flatMap(({ summaries }) => summaries.map(({ row }) => `| ${row} |`)).join("\n")}

## Event-count batches (Bare)

How dispatch scales with the number of registered handlers (1/32/512), on
every stack. Each side registers one handler per event: HTTP mixes literal
and parameterized routes, ws/messaging mix literal events and trie patterns,
gRPC generates N proto methods. Nest matches ws/messaging events exactly, so
its pattern rows register the concrete event names; the difference between
map and pattern dispatch is itself what these rows measure. Efkit selector
costs: HTTP holds bootstrap-prebound lifecycles; ws/messaging/gRPC dispatch
through per-adapter, namespace-partitioned tries. Same audits and lanes as
the published matrix; misses are covered by the selector microbenchmark.

| Transport | Count/Mix | Efkit/uWS (ops/s) | Nest/Fastify (ops/s) | Nest/Express (ops/s) |
| --- | --- | ---: | ---: | ---: |
${batchRows.map((row) => `| ${row} |`).join("\n")}

## DI-only resolution batches

Plan item 1.0: isolated container speed with no handlers' hooks and no
transport. One operation creates a scope, resolves its tokens through the
stack's real container surface, and disposes the scope; registration is
startup-time and excluded. Efkit drives a minimal compiled message lifecycle
(the container has no bare scoped-resolve API) and resolves the N singletons
through the handler's factory-injected owner-scoped \`DIContainer\` view.
Nest resolves the N singletons through \`ModuleRef.get\` and the M providers
through \`ModuleRef.resolve(token, ContextIdFactory.create())\` in a real
application context. Efkit registers no request-scoped providers — that
asymmetry is a recorded plan finding, so \`ns/resolve\` divides by N+M for Nest
and by N for Efkit (\`scope only\` when an Efkit cell resolves nothing). Same
audits (token identity, scoped isolation across overlapping operations,
disposal before completion) and lanes as the matrix.

| Mix | Stack | Median ops/s | Range ops/s | p50 ms | p99 ms | Server CPU µs/op | ns/resolve | Completed operations per round |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${diRows.map((row) => `| ${row} |`).join("\n")}
`;
}
