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

function median(values) {
  if (!values.length) {
    return undefined;
  }
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function workloadCategory(name) {
  return (
    /^(HTTP|WebSocket|Messaging)\b/.exec(name.replace(/^NestJS comparison: /, ""))?.[1] ?? "Other"
  );
}

function measuredCategories(report) {
  const categories = new Set();
  for (const file of report.testResults) {
    for (const test of file.assertionResults) {
      for (const benchmark of test.benchmarks ?? []) {
        if (benchmark.tasks.length) {
          categories.add(workloadCategory(benchmark.name));
        }
      }
    }
  }
  return ["HTTP", "WebSocket", "Messaging"].filter((category) => categories.has(category));
}

function comparisonRows(test) {
  const groups = Map.groupBy(
    (test.benchmarks ?? []).filter(({ tasks }) => tasks.length),
    (benchmark) => benchmark.name,
  );
  return Array.from(groups, ([name, rounds]) => {
    const effex = [];
    const nest = [];
    for (const { tasks } of rounds) {
      for (const task of tasks) {
        if (!task.name.startsWith("Effex /")) {
          continue;
        }
        const value = task.latency?.mean;
        const baseline = nestBaseline(task, tasks)?.latency?.mean;
        if (Number.isFinite(value) && value >= 0 && Number.isFinite(baseline) && baseline > 0) {
          effex.push(value * 1000);
          nest.push(baseline * 1000);
        }
      }
    }
    const value = median(effex);
    const baseline = median(nest);
    const label = name
      .replace(/^NestJS comparison: /, "")
      .replace(" / node:http keep-alive", "")
      .replace(" / loopback / concurrency 1", "")
      .replace(" / Express baseline", "");
    return {
      category: workloadCategory(name),
      html: `<tr><th scope="row" title="${escape(name)}">${escape(label)}</th>
      <td>${number(value, 3)}</td><td>${number(baseline, 3)}</td>
      ${change(value, baseline, false, "µs", "nestjs")}<td>${effex.length}</td></tr>`,
    };
  });
}

function comparisonSummary(rows) {
  const groups = Map.groupBy(rows, (row) => row.category);
  const categories = ["HTTP", "WebSocket", "Messaging", ...(groups.has("Other") ? ["Other"] : [])];
  return categories
    .map((category) => {
      const entries = groups.get(category);
      return `<section aria-label="${category} comparison"><h2>${category}</h2>
      ${
        entries?.length
          ? `<div class="table-wrap"><table>
        <thead><tr><th scope="col">Workload</th><th scope="col">Effex (µs)</th><th scope="col">NestJS (µs)</th><th scope="col">Effex vs NestJS</th><th scope="col">Paired rounds</th></tr></thead>
        <tbody>${entries.map((row) => row.html).join("")}</tbody></table></div>`
          : "<p>Not measured in this run.</p>"
      }</section>`;
    })
    .join("");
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

function renderRun(report, name, index, previousRun, comparison, selected) {
  const historical = comparison !== "nestjs";
  const previous = historical ? indexTasks(previousRun?.report) : new Map();
  const changeLabel = historical ? "Change vs prev" : "Effex vs NestJS";
  const referenceLabel = historical ? "previous report" : "NestJS (same workload and round)";
  const sections = [];
  const rows = [];
  const failures = renderFailures(report);
  let measurements = 0;
  for (const file of report.testResults) {
    for (const test of file.assertionResults) {
      if (!historical) {
        rows.push(...comparisonRows(test));
      }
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
      (test.benchmarks ?? []).some((benchmark) => benchmark.name.includes(" / matched middleware")),
    ),
  );
  const hasNodeHttp = report.testResults.some((file) =>
    file.assertionResults.some((test) =>
      (test.benchmarks ?? []).some((benchmark) =>
        benchmark.name.includes(" / node:http keep-alive /"),
      ),
    ),
  );
  const hasHttp = report.testResults.some((file) =>
    file.assertionResults.some((test) =>
      (test.benchmarks ?? []).some((benchmark) => /\bHTTP (?:GET|POST)\b/.test(benchmark.name)),
    ),
  );
  const adapter = report.testResults.some((file) =>
    file.assertionResults.some((test) =>
      (test.benchmarks ?? []).some((benchmark) => benchmark.name.endsWith(" / Express baseline")),
    ),
  )
    ? "Express"
    : "Fastify";
  const methodology = hasNestBenchmarks
    ? `<section>
      <h2>Effex vs NestJS: methodology</h2>
      <p>HTTP: Effex/uWebSockets vs NestJS/${adapter}. ${adapter === "Express" ? "This run samples HTTP only, with Express ETags and X-Powered-By disabled." : "WebSocket: Effex/uWebSockets vs NestJS/ws, with identical JSON frames."} These are different transport stacks, not an isolated framework-overhead comparison.</p>
      <p>One operation is one completed HTTP request (including reading the response body), WebSocket request/reply, JSON publication to a memory sink, or byte-record decode and handler dispatch. Network cases use persistent loopback connections at concurrency 1. HTTP JSON echo parses and serializes without schema validation on either side.</p>
      ${hasHttp ? `<p>${hasNodeHttp ? `HTTP client: node:http with one keep-alive connection per endpoint, identical body reads and a 10-second operation deadline on both stacks. The server remains uWebSockets for Effex and ${adapter} for NestJS. HTTP workload names identify this client; do not compare their timings directly with historical fetch-client runs.` : "Historical HTTP client: global fetch with a 10-second operation deadline. This can include client-side idle-socket validation waits; these HTTP measurements are not equivalent to newer node:http keep-alive workloads."}</p>` : ""}
      <p>Messaging uses benchmark-only in-memory adapters and NestJS ClientProxy/EventPattern dispatch. Publication records JSON without delivery; consumption decodes the same UTF-8 bytes and waits for the handler. No broker, network, persistence or acknowledgement is measured.</p>
      ${hasMatchedMiddleware ? "<p>Rows labelled matched middleware retain the original workloads and add shared before/after hooks, immutable UUID/timestamp metadata, a per-invocation store and resource cleanup. Effex uses event middleware and scoped finalizers; NestJS uses native interceptors and RxJS finalization. Setup checks completed hooks and zero active resources after each operation. NestJS consumption waits for interceptor Observable completion through its processing-end hook. Publication is not duplicated. This matches the stated middleware work, not all tracing, retry or cancellation semantics.</p>" : ""}
      <p>Each workload has four paired rounds, alternating which framework runs first, with at least 250 ms warmup, 500 ms sampling and 10 measured iterations per entry. Samples include client and Promise/Effect boundary overhead, run in the same process through Vitest's source module runner, and exclude startup and shutdown. Each Effex percentage compares against NestJS for the same workload and round. RME and P99 describe these samples, not production throughput or statistical significance.</p>
      <p>Per-stage/function duration diagnostics are excluded from sampling. The current benchmark runner forces EFFEX_TRACE_TIMING=0 in its child process; regular framework span semantics are not disabled by that flag.</p>
    </section>`
    : "";
  const errors = failures.length ? `<section><h2>Failures</h2>${failures.join("")}</section>` : "";
  const empty = "<section><h2>No measurements recorded</h2></section>";
  const badge = `<span class="badge ${status.toLowerCase()}">${status}</span>`;
  if (!historical) {
    return `<div class="run" id="panel-${index}" ${selected ? "" : "hidden"}>
      <div class="summary">${badge}
        ${hasHttp ? `<span class="badge">HTTP: uWS vs ${adapter} · ${hasNodeHttp ? "node:http keep-alive" : "historical fetch"}</span>` : ""}
        <a href="./${escape(encodeURIComponent(name))}">Raw JSON</a>
      </div>
      ${errors}
      ${
        rows.length
          ? `${comparisonSummary(rows)}
        <details><summary>Individual rounds (${measurements} measurements)</summary>${sections.join("\n")}</details>`
          : empty
      }
      ${methodology ? `<details><summary>Methodology</summary>${methodology}</details>` : ""}
    </div>`;
  }
  return `<div class="run" id="panel-${index}" role="tabpanel" aria-labelledby="tab-${index}" tabindex="0">
    <div class="summary">${badge}
      <span class="badge">${number(measurements, 0)} measurements</span>
      <span class="badge">${number(report.numPassedTests, 0)} passed &middot; ${number(report.numFailedTests, 0)} failed &middot; ${number(report.numPendingTests, 0)} skipped</span>
    </div>
    <p>Source: ${escape(name)}</p>
    <p>${previousRun ? `Compared with previous report: ${escape(previousRun.name)}` : "No previous report available."}</p>
    ${methodology}${errors}${sections.length ? sections.join("\n") : empty}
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
  const coverage =
    comparison === "nestjs" ? runs.map(({ report }) => measuredCategories(report)) : [];
  const complete = coverage.findIndex(
    (categories, index) => categories.length === 3 && runs[index].report.success,
  );
  const selected = Math.max(0, complete);
  const tabs = runs.map(({ report, name }, index) => {
    const date = new Date(report.startTime).toISOString();
    if (comparison === "nestjs") {
      const categories = coverage[index];
      const label = categories.length
        ? categories.join(" + ") + (categories.length === 1 ? " only" : "")
        : "No capability measurements";
      return `<option value="${index}" ${index === selected ? "selected" : ""} title="${escape(name)}">${escape(date.replace("T", " ").replace("Z", " UTC"))} · ${label}</option>`;
    }
    return `<button type="button" role="tab" id="tab-${index}" aria-controls="panel-${index}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" title="${escape(name)}">${escape(date)}</button>`;
  });
  const panels = runs.map(({ report, name }, index) =>
    renderRun(report, name, index, runs[index + 1], comparison, index === selected),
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
    details { margin: 1rem 0; } summary { cursor: pointer; }
    select { max-width: 100%; padding: .45rem; } .summary a { align-self: center; color: #7dd3c7; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; color: #ffb6b6; }
  </style>
</head>
<body>
  <header>
    <div class="eyebrow">Effex / benchmark</div>
    <h1>${escape(heading)}</h1>
    ${
      comparison === "nestjs"
        ? "<p>HTTP, WebSocket and messaging. Median of mean latencies from matched rounds; lower is better. Each percentage compares Effex with NestJS in the selected run.</p><p>The latest passing run covering all three capabilities is selected when available. Missing workloads are never filled from another run.</p>"
        : `<p>Synthetic workloads. Latencies are milliseconds; RME is the relative margin of error for latency. Compare identical workloads across repeated runs.</p>
    <p>Run times are UTC. The newest run appears first.</p>
    <p>Changes are rounded percentages against the immediately previous JSON report, matching file, test, group and workload names. Higher throughput and lower latency are better; hover over a change to see the previous value. New workloads and unavailable comparisons have no percentage. Changes describe measurements, not statistical significance.</p>`
    }
  </header>
  ${
    !tabs.length
      ? "<section><h2>No benchmark reports found</h2></section>"
      : comparison === "nestjs"
        ? `<label>Run (newest first) <select id="run-picker">${tabs.join("")}</select></label>`
        : `<div class="tabs" role="tablist" aria-label="Benchmark run time">${tabs.join("")}</div>`
  }
  ${panels.join("\n")}
  <script>
    const picker = document.getElementById("run-picker");
    picker?.addEventListener("change", () => {
      document.querySelectorAll(".run").forEach((panel, i) => { panel.hidden = i !== picker.selectedIndex; });
    });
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
