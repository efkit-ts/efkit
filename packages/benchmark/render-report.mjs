function escape(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return entities[character];
  });
}

function number(value, maximumFractionDigits) {
  return Number.isFinite(value)
    ? new Intl.NumberFormat("en-US", { maximumFractionDigits }).format(value)
    : "&mdash;";
}

function taskKey(file, test, benchmark, task) {
  return JSON.stringify([file.name, test.fullName, benchmark.name, task.name]);
}

function indexTasks(report) {
  const tasks = new Map();
  for (const file of report?.testResults ?? []) {
    for (const test of file.assertionResults) {
      for (const benchmark of test.benchmarks ?? []) {
        for (const task of benchmark.tasks) {
          tasks.set(taskKey(file, test, benchmark, task), task);
        }
      }
    }
  }
  return tasks;
}

function change(value, previous, higherIsBetter, unit, comparison = "previous") {
  const againstNest = comparison === "nestjs";
  const percent = ((value - previous) / previous) * 100;
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    !Number.isFinite(previous) ||
    previous <= 0 ||
    !Number.isFinite(percent)
  ) {
    return `<td class="change unavailable" title="No comparable ${againstNest ? "NestJS" : "previous"} value">&mdash;</td>`;
  }
  const rounded = Number(percent.toFixed(2));
  let direction = "unchanged";
  let label = "unchanged";
  let formatted = "0";
  if (rounded !== 0) {
    const improved = rounded > 0 === higherIsBetter;
    direction = improved ? "improved" : "regressed";
    label = improved ? (againstNest ? "faster" : "better") : againstNest ? "slower" : "worse";
    const sign = rounded > 0 ? "+" : "";
    formatted = `${sign}${number(rounded, 2)}`;
  }
  return `<td class="change ${direction}" title="${againstNest ? "NestJS" : "Previous"}: ${number(previous, 6)} ${unit}">${formatted}% (${label})</td>`;
}

function measurement(task, previous, hasPreviousRun, comparison = "previous") {
  const rme = task.latency?.rme;
  const delta = (value, baseline, higherIsBetter, unit) => {
    if (comparison === "nestjs" && task === previous) {
      return '<td class="change unchanged" title="NestJS reference for this workload and round">Baseline</td>';
    }
    return change(value, baseline, higherIsBetter, unit, comparison);
  };
  return `<tr>
    <th scope="row">${escape(task.name)}${hasPreviousRun && !previous ? ' <span class="badge new">New</span>' : ""}</th>
    <td>${number(task.throughput?.mean, 2)}</td>
    ${delta(task.throughput?.mean, previous?.throughput?.mean, true, "ops / sec")}
    <td>${number(task.latency?.mean, 6)}</td>
    ${delta(task.latency?.mean, previous?.latency?.mean, false, "ms")}
    <td>${number(task.latency?.p99, 6)}</td>
    ${delta(task.latency?.p99, previous?.latency?.p99, false, "ms")}
    <td>${Number.isFinite(rme) ? `${number(rme, 2)}%` : "&mdash;"}</td>
    <td>${number(task.latency?.samplesCount, 0)}</td>
  </tr>`;
}

function nestBaseline(task, tasks) {
  const round = / \/ round \d+$/.exec(task.name)?.[0];
  if (!round || !/^(?:Effex|NestJS) \//.test(task.name)) {
    return undefined;
  }
  return tasks.find(
    (candidate) => candidate.name.startsWith("NestJS /") && candidate.name.endsWith(round),
  );
}

function renderFailures(report) {
  const failures = [];
  for (const file of report.testResults) {
    if (file.message) {
      failures.push(`<h3>${escape(file.name)}</h3><pre>${escape(file.message)}</pre>`);
    }
    for (const test of file.assertionResults) {
      for (const failure of test.failureMessages) {
        failures.push(`<h3>${escape(test.fullName)}</h3><pre>${escape(failure)}</pre>`);
      }
    }
  }
  return failures;
}

function renderRun(report, name, index, previousRun, comparison) {
  const historical = comparison !== "nestjs";
  const previous = historical ? indexTasks(previousRun?.report) : new Map();
  const changeLabel = historical ? "Change vs prev" : "Effex vs NestJS";
  const referenceLabel = historical ? "previous report" : "NestJS (same workload and round)";
  const sections = [];
  const failures = renderFailures(report);
  let measurements = 0;
  for (const file of report.testResults) {
    for (const test of file.assertionResults) {
      for (const benchmark of test.benchmarks ?? []) {
        measurements += benchmark.tasks.length;
        if (benchmark.tasks.length === 0) {
          continue;
        }
        sections.push(`<section>
          <h2>${escape(benchmark.name)}</h2>
          <div class="table-wrap"><table>
            <thead><tr><th scope="col">Workload</th><th scope="col">ops / sec</th><th scope="col" aria-label="Throughput change vs ${referenceLabel}">${changeLabel}</th><th scope="col">Mean ms</th><th scope="col" aria-label="Mean latency change vs ${referenceLabel}">${changeLabel}</th><th scope="col">P99 ms</th><th scope="col" aria-label="P99 latency change vs ${referenceLabel}">${changeLabel}</th><th scope="col">RME</th><th scope="col">Samples</th></tr></thead>
            <tbody>${benchmark.tasks
              .map((task) =>
                measurement(
                  task,
                  historical
                    ? previous.get(taskKey(file, test, benchmark, task))
                    : nestBaseline(task, benchmark.tasks),
                  historical && previousRun !== undefined,
                  comparison,
                ),
              )
              .join("")}</tbody>
          </table></div>
        </section>`);
      }
    }
  }
  const status = report.success ? "Passed" : "Failed";
  const hasNestBenchmarks = report.testResults.some((file) =>
    /(?:^|[/\\])nestjs\.bench\.ts$/.test(file.name),
  );
  const hasMatchedMiddleware = report.testResults.some((file) =>
    file.assertionResults.some((test) =>
      (test.benchmarks ?? []).some((benchmark) => benchmark.name.endsWith(" / matched middleware")),
    ),
  );
  return `<div class="run" id="panel-${index}" role="tabpanel" aria-labelledby="tab-${index}" tabindex="0">
    <div class="summary">
      <span class="badge ${status.toLowerCase()}">${status}</span>
      <span class="badge">${number(measurements, 0)} measurements</span>
      <span class="badge">${number(report.numPassedTests, 0)} passed &middot; ${number(report.numFailedTests, 0)} failed &middot; ${number(report.numPendingTests, 0)} skipped</span>
    </div>
    <p>Source: ${escape(name)}</p>
    <p>${historical ? (previousRun ? `Compared with previous report: ${escape(previousRun.name)}` : "No previous report available.") : "Baseline: NestJS for the same workload and round in this run."}</p>
    ${
      hasNestBenchmarks
        ? `<section>
      <h2>Effex vs NestJS: methodology</h2>
      <p>HTTP: Effex/uWebSockets vs NestJS/Fastify. WebSocket: Effex/uWebSockets vs NestJS/ws, with identical JSON frames. These are different transport stacks, not an isolated framework-overhead comparison. Fastify and ws are NestJS performance-oriented choices, not a proven fastest configuration for every workload.</p>
      <p>One operation is one completed HTTP request (including reading the response body), WebSocket request/reply, JSON publication to a memory sink, or byte-record decode and handler dispatch. Network cases use persistent loopback connections at concurrency 1. HTTP JSON echo parses and serializes without schema validation on either side.</p>
      <p>Messaging uses benchmark-only in-memory adapters and NestJS ClientProxy/EventPattern dispatch. Publication records JSON without delivery; consumption decodes the same UTF-8 bytes and waits for the handler. No broker, network, persistence or acknowledgement is measured.</p>
      ${hasMatchedMiddleware ? "<p>Rows labelled matched middleware retain the original workloads and add shared before/after hooks, immutable UUID/timestamp metadata, a per-invocation store and resource cleanup. Effex uses event middleware and scoped finalizers; NestJS uses native interceptors and RxJS finalization. Setup checks completed hooks and zero active resources after each operation. NestJS consumption waits for interceptor Observable completion through its processing-end hook. Publication is not duplicated. This matches the stated middleware work, not all tracing, retry or cancellation semantics.</p>" : ""}
      <p>Each workload has four paired rounds, alternating which framework runs first, with at least 250 ms warmup, 500 ms sampling and 10 measured iterations per entry. Samples include client and Promise/Effect boundary overhead, run in the same process through Vitest's source module runner, and exclude startup and shutdown. Each Effex percentage compares against NestJS for the same workload and round. RME and P99 describe these samples, not production throughput or statistical significance.</p>
    </section>`
        : ""
    }
    ${failures.length ? `<section><h2>Failures</h2>${failures.join("")}</section>` : ""}
    ${sections.length ? sections.join("\n") : "<section><h2>No measurements recorded</h2></section>"}
  </div>`;
}

export function renderReport(
  runs,
  {
    title = "Effex benchmark reports",
    heading = "Benchmark reports",
    comparison = "previous",
  } = {},
) {
  const tabs = runs.map(({ report, name }, index) => {
    const date = new Date(report.startTime).toISOString();
    return `<button type="button" role="tab" id="tab-${index}" aria-controls="panel-${index}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" title="${escape(name)}">${escape(date)}</button>`;
  });
  const panels = runs.map(({ report, name }, index) =>
    renderRun(report, name, index, runs[index + 1], comparison),
  );
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(title)}</title>
  <style>
    :root { color-scheme: dark; font-family: system-ui, sans-serif; background: #101725; color: #e8edf5; }
    body { max-width: 1500px; margin: auto; padding: 2rem 1rem 4rem; }
    h1 { font-size: clamp(1.7rem, 4vw, 2.5rem); margin: .2rem 0; }
    h2 { font-size: 1.15rem; margin: 0 0 1rem; }
    h3 { font-size: 1rem; overflow-wrap: anywhere; }
    p { line-height: 1.5; color: #aab9cf; }
    .eyebrow { color: #7dd3c7; font-size: .8rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
    .summary { display: flex; flex-wrap: wrap; gap: .6rem; margin: 1.4rem 0; }
    .badge { background: #233148; border-radius: 999px; padding: .45rem .8rem; font-size: .9rem; }
    .passed { color: #8ae5b4; } .failed { color: #ff9a9a; }
    .tabs { display: flex; gap: .5rem; overflow-x: auto; padding: .3rem 0; }
    .tabs button { background: #233148; color: #e8edf5; border: 1px solid #40536d; border-radius: 8px; padding: .7rem .9rem; white-space: nowrap; cursor: pointer; }
    .tabs button[aria-selected="true"] { border-color: #7dd3c7; color: #7dd3c7; }
    .tabs button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    section { background: #172235; border: 1px solid #293950; border-radius: 12px; padding: 1.2rem; margin: 1rem 0; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: .7rem; border-bottom: 1px solid #293950; text-align: right; white-space: nowrap; }
    th:first-child { text-align: left; }
    thead th { color: #aab9cf; font-size: .8rem; }
    tbody th { font-weight: 500; }
    tbody tr:last-child > * { border-bottom: 0; }
    .change { font-size: .85rem; }
    .improved { color: #8ae5b4; } .regressed { color: #ff9a9a; }
    .unchanged, .unavailable { color: #aab9cf; }
    .new { color: #7dd3c7; font-size: .75rem; padding: .2rem .4rem; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; color: #ffb6b6; }
  </style>
</head>
<body>
  <header>
    <div class="eyebrow">Effex / benchmark</div>
    <h1>${escape(heading)}</h1>
    <p>${comparison === "nestjs" ? "Synthetic matched workloads. Latencies are milliseconds; RME is the relative margin of error for latency. Compare Effex directly with NestJS within each round." : "Synthetic workloads. Latencies are milliseconds; RME is the relative margin of error for latency. Compare identical workloads across repeated runs."}</p>
    <p>Run times are UTC. The newest run appears first.</p>
    <p>${comparison === "nestjs" ? "Effex vs NestJS percentages use (Effex - NestJS) / NestJS * 100 for the same workload and round in this run. Higher throughput and lower mean/P99 latency mean Effex is faster; green means faster, red means slower. NestJS rows are the baseline; hover over a percentage to see the NestJS value. Missing or zero baselines have no percentage. Tabs select runs, not comparison baselines. Percentages describe measurements, not statistical significance." : "Changes are rounded percentages against the immediately previous JSON report, matching file, test, group and workload names. Higher throughput and lower latency are better; hover over a change to see the previous value. New workloads and unavailable comparisons have no percentage. Changes describe measurements, not statistical significance."}</p>
  </header>
  ${tabs.length ? `<div class="tabs" role="tablist" aria-label="Benchmark run time">${tabs.join("")}</div>` : "<section><h2>No benchmark reports found</h2></section>"}
  ${panels.join("\n")}
  <script>
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));
    function select(index, focus) {
      tabs.forEach((tab, i) => {
        const selected = i === index;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        panels[i].hidden = !selected;
      });
      if (focus) tabs[index].focus();
    }
    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => select(index, false));
      tab.addEventListener("keydown", (event) => {
        let next;
        if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        else return;
        event.preventDefault();
        select(next, true);
      });
    });
    if (tabs.length) select(0, false);
  </script>
</body>
</html>
`;
}
