import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderReport } from "../render-report.mjs";
import { writeHistory } from "../write-history.mjs";

function benchmarkRun(name, startTime, tasks) {
  return {
    name,
    report: {
      startTime,
      success: true,
      numPassedTests: 1,
      numFailedTests: 0,
      numPendingTests: 0,
      testResults: [
        {
          name: "suite.ts",
          message: "",
          assertionResults: [
            {
              failureMessages: [],
              benchmarks: [{ name: "group", tasks }],
            },
          ],
        },
      ],
    },
  };
}

function measuredTask(name, throughput, mean, p99) {
  return { name, throughput: { mean: throughput }, latency: { mean, p99 } };
}

test("renders benchmark statistics and escapes workload names", () => {
  const report = {
    startTime: 0,
    success: true,
    numPassedTests: 1,
    numFailedTests: 0,
    numPendingTests: 0,
    testResults: [
      {
        message: "",
        assertionResults: [
          {
            failureMessages: [],
            benchmarks: [
              {
                name: "HTTP <test>",
                tasks: [
                  {
                    name: 'GET "route"',
                    throughput: { mean: 1234.5 },
                    latency: { mean: 0.125, p99: 0.5, rme: 1.5, samplesCount: 100 },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const html = renderReport([{ name: "test.json", report }]);
  assert.match(html, /HTTP &lt;test&gt;/);
  assert.match(html, /GET &quot;route&quot;/);
  assert.match(html, /1,234\.5/);
  assert.match(html, /0\.125/);
  assert.match(html, /0\.5/);
  assert.match(html, /1\.5%/);
  assert.match(html, /100/);
  assert.match(html, /1 measurements/);
});

test("compares matching workloads with the previous run regardless of row order", () => {
  const previous = benchmarkRun("previous<&>.json", 0, [
    measuredTask("slower", 100, 1, 2),
    measuredTask("faster", 100, 1, 2),
    measuredTask("same", 100, 1, 2),
  ]);
  const current = benchmarkRun("current.json", 1000, [
    measuredTask("faster", 120, 0.75, 1.5),
    measuredTask("slower", 80, 1.25, 2.5),
    measuredTask("same", 100, 1, 2),
  ]);
  const html = renderReport([current, previous]);
  assert.match(html, /Compared with previous report: previous&lt;&amp;&gt;\.json/);
  assert.match(html, /class="change improved"[^>]*>\+20% \(better\)/);
  assert.match(html, /class="change improved"[^>]*>-25% \(better\)/);
  assert.match(html, /class="change regressed"[^>]*>-20% \(worse\)/);
  assert.match(html, /class="change regressed"[^>]*>\+25% \(worse\)/);
  assert.match(html, /0% \(unchanged\)/);
  assert.match(html, /title="Previous: 100 ops \/ sec"/);
  assert.match(html, /title="Previous: 1 ms"/);
});

test("uses the immediately previous JSON without falling back past filtered runs", () => {
  const oldest = benchmarkRun("oldest.json", 0, [measuredTask("missing", 100, 1, 2)]);
  const previous = benchmarkRun("filtered.json", 1000, [measuredTask("matching", 100, 1, 2)]);
  const current = benchmarkRun("current.json", 2000, [
    measuredTask("missing", 200, 0.5, 1),
    measuredTask("matching", 120, 0.75, 1.5),
  ]);
  const html = renderReport([current, previous, oldest]);
  assert.match(html, /Compared with previous report: filtered\.json/);
  assert.match(html, /missing <span class="badge new">New<\/span>/);
  assert.match(html, /class="change improved"[^>]*>\+20% \(better\)/);
  assert.doesNotMatch(html, /\+100% \(better\)/);
});

test("renders subprecision changes as neutral without negative zero", () => {
  const previous = benchmarkRun("previous.json", 0, [measuredTask("work", 100, 1, 2)]);
  const current = benchmarkRun("current.json", 1000, [
    measuredTask("work", 99.999, 0.99999, 1.99999),
  ]);
  const html = renderReport([current, previous]);
  assert.equal((html.match(/0% \(unchanged\)/g) ?? []).length, 3);
  assert.doesNotMatch(html, /-0%/);
});

test("does not compare identically named workloads from different files or groups", () => {
  for (const kind of ["file", "group"]) {
    const previous = benchmarkRun("previous.json", 0, [measuredTask("work", 100, 1, 2)]);
    const current = benchmarkRun("current.json", 1000, [measuredTask("work", 200, 0.5, 1)]);
    if (kind === "file") {
      previous.report.testResults[0].name = "other.ts";
    } else {
      previous.report.testResults[0].assertionResults[0].benchmarks[0].name = "other";
    }
    const html = renderReport([current, previous]);
    assert.match(html, /work <span class="badge new">New<\/span>/);
    assert.doesNotMatch(html, /\+100% \(better\)/);
  }
});

test("handles missing, zero and non-finite comparison metrics without invalid percentages", () => {
  const previous = benchmarkRun("previous.json", 0, [
    measuredTask("unavailable", 0, undefined, Number.POSITIVE_INFINITY),
    measuredTask("zero current", 100, 1, 2),
  ]);
  const current = benchmarkRun("current.json", 1000, [
    measuredTask("unavailable", 100, 1, Number.POSITIVE_INFINITY),
    measuredTask("zero current", 0, 0, 0),
  ]);
  const html = renderReport([current, previous]);
  assert.equal((html.match(/class="change unavailable"/g) ?? []).length, 9);
  assert.match(html, /-100% \(worse\)/);
  assert.match(html, /-100% \(better\)/);
  assert.doesNotMatch(html, /NaN|Infinity/);
  assert.match(html, /No previous report available/);
});

test("reports failures even when no benchmark completed", () => {
  const report = {
    startTime: 0,
    success: false,
    numPassedTests: 0,
    numFailedTests: 1,
    numPendingTests: 0,
    testResults: [
      {
        name: "suite.ts",
        message: "",
        assertionResults: [
          {
            fullName: "bad <case>",
            failureMessages: ["failed & stopped"],
          },
        ],
      },
    ],
  };
  const html = renderReport([{ name: "test.json", report }]);
  assert.match(html, /Failed/);
  assert.match(html, /bad &lt;case&gt;/);
  assert.match(html, /failed &amp; stopped/);
  assert.match(html, /No measurements recorded/);
});

test("labels NestJS comparisons with their transport and sampling limitations", () => {
  const run = benchmarkRun("comparison.json", 0, [
    measuredTask("Effex / round 1", 100, 1, 2),
    measuredTask("NestJS / round 1", 200, 0.5, 1),
  ]);
  assert.doesNotMatch(renderReport([run]), /Effex vs NestJS: methodology/);
  run.report.testResults[0].name = "/workspace/bench/nestjs.bench.ts";
  const html = renderReport([run], { comparison: "nestjs" });
  assert.match(html, /Effex vs NestJS: methodology/);
  assert.match(html, /NestJS\/Fastify/);
  assert.match(html, /NestJS\/ws/);
  assert.match(html, /concurrency 1/);
  assert.match(html, /without schema validation/);
  assert.match(html, /No broker, network, persistence or acknowledgement/);
  assert.match(html, /four paired rounds/);
  assert.match(html, /same workload and round/);
  assert.doesNotMatch(html, /Rows labelled matched middleware/);
  run.report.testResults[0].assertionResults[0].benchmarks[0].name += " / matched middleware";
  const matched = renderReport([run], { comparison: "nestjs" });
  assert.match(matched, /Rows labelled matched middleware/);
  assert.match(matched, /per-invocation store and resource cleanup/);
  assert.match(matched, /native interceptors and RxJS finalization/);
  assert.match(matched, /waits for interceptor Observable completion/);
  assert.match(matched, /not all tracing, retry or cancellation semantics/);
});

test("compares Effex with NestJS in the same round instead of the previous run", () => {
  const previous = benchmarkRun("previous.json", 0, [
    measuredTask("Effex / uWebSockets / round 1", 1, 100, 200),
    measuredTask("NestJS / Fastify + ws / round 1", 1000, 0.1, 0.2),
  ]);
  const current = benchmarkRun("current.json", 1000, []);
  current.report.testResults[0].assertionResults[0].benchmarks = [
    {
      name: "HTTP GET",
      tasks: [
        measuredTask("NestJS / Fastify + ws / round 1", 100, 1, 2),
        measuredTask("Effex / uWebSockets / round 1", 120, 0.75, 1.5),
      ],
    },
    {
      name: "HTTP GET",
      tasks: [
        measuredTask("Effex / uWebSockets / round 2", 160, 2.5, 5),
        measuredTask("NestJS / Fastify + ws / round 2", 200, 2, 4),
      ],
    },
    {
      name: "WebSocket",
      tasks: [
        measuredTask("Effex / uWebSockets / round 1", 100, 1, 2),
        measuredTask("NestJS / Fastify + ws / round 1", 100, 1, 2),
      ],
    },
  ];
  const html = renderReport([current, previous], { comparison: "nestjs" });
  const currentHtml = html.split('<div class="run" id="panel-1"')[0];
  assert.match(currentHtml, /Effex vs NestJS/);
  assert.match(currentHtml, /class="change improved"[^>]*>\+20% \(faster\)/);
  assert.match(currentHtml, /class="change improved"[^>]*>-25% \(faster\)/);
  assert.match(currentHtml, /class="change regressed"[^>]*>-20% \(slower\)/);
  assert.match(currentHtml, /class="change regressed"[^>]*>\+25% \(slower\)/);
  assert.equal((currentHtml.match(/0% \(unchanged\)/g) ?? []).length, 3);
  assert.equal((currentHtml.match(/>Baseline<\/td>/g) ?? []).length, 9);
  assert.match(currentHtml, /title="NestJS: 100 ops \/ sec"/);
  assert.match(currentHtml, /title="NestJS: 1 ms"/);
  assert.doesNotMatch(html, /Change vs prev|previous report|Previous:|badge new/);
});

test("does not use another round or a previous run when NestJS cannot be compared", () => {
  const previous = benchmarkRun("previous.json", 0, [
    measuredTask("Effex / round 1", 100, 1, 2),
    measuredTask("NestJS / round 1", 100, 1, 2),
  ]);
  const cases = [
    [measuredTask("Effex / round 1", 120, 0.75, 1.5)],
    [measuredTask("Effex / round 1", 120, 0.75, 1.5), measuredTask("NestJS / round 2", 100, 1, 2)],
    [
      measuredTask("Effex / round 1", 120, 0.75, Number.POSITIVE_INFINITY),
      measuredTask("NestJS / round 1", 0, undefined, Number.POSITIVE_INFINITY),
    ],
  ];
  for (const tasks of cases) {
    const current = benchmarkRun("current.json", 1000, tasks);
    const html = renderReport([current, previous], { comparison: "nestjs" });
    const currentHtml = html.split('<div class="run" id="panel-1"')[0];
    assert.equal((currentHtml.match(/class="change unavailable"/g) ?? []).length, 3);
    assert.match(currentHtml, /No comparable NestJS value/);
    assert.doesNotMatch(currentHtml, /% \((?:faster|slower)\)|NaN|Infinity|badge new/);
  }
});

test("collects all JSON reports in newest-first timestamp tabs", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "effex-report-"));
  context.after(() => rmSync(directory, { recursive: true }));
  const report = {
    success: true,
    numPassedTests: 0,
    numFailedTests: 0,
    numPendingTests: 0,
    testResults: [],
  };
  writeFileSync(join(directory, "old.json"), JSON.stringify({ ...report, startTime: 0 }));
  writeFileSync(join(directory, "new.json"), JSON.stringify({ ...report, startTime: 1000 }));
  writeFileSync(join(directory, "ignored.html"), "not a report");
  const html = readFileSync(writeHistory(directory), "utf8");
  assert.equal((html.match(/<button type="button" role="tab"/g) ?? []).length, 2);
  assert.equal((html.match(/<div class="run" id="panel-/g) ?? []).length, 2);
  assert.ok(html.indexOf("1970-01-01T00:00:01.000Z") < html.indexOf("1970-01-01T00:00:00.000Z"));
  assert.match(html, /Source: new\.json/);
  assert.match(html, /Source: old\.json/);
});

test("reports invalid JSON without overwriting existing history", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "effex-report-"));
  context.after(() => rmSync(directory, { recursive: true }));
  const output = writeHistory(directory);
  const previous = readFileSync(output, "utf8");
  writeFileSync(join(directory, "broken.json"), "{");
  assert.throws(() => writeHistory(directory), /Cannot read benchmark report: .*broken\.json/);
  assert.equal(readFileSync(output, "utf8"), previous);
});

test("keeps comparison history separate from regular runs with its own heading", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "effex-report-"));
  context.after(() => rmSync(directory, { recursive: true }));
  const comparison = join(directory, "nestjs");
  mkdirSync(comparison);
  const regular = benchmarkRun("internal.json", 0, [measuredTask("internal", 100, 1, 2)]);
  const paired = benchmarkRun("comparison.json", 1000, [measuredTask("paired", 200, 0.5, 1)]);
  writeFileSync(join(directory, regular.name), JSON.stringify(regular.report));
  writeFileSync(join(comparison, paired.name), JSON.stringify(paired.report));

  const mainHtml = readFileSync(writeHistory(directory), "utf8");
  const comparisonHtml = readFileSync(
    writeHistory(comparison, {
      title: "Effex vs NestJS benchmarks",
      heading: "Effex vs NestJS",
    }),
    "utf8",
  );
  assert.match(mainHtml, /Source: internal\.json/);
  assert.doesNotMatch(mainHtml, /comparison\.json/);
  assert.match(mainHtml, /<h1>Benchmark reports<\/h1>/);
  assert.match(comparisonHtml, /Source: comparison\.json/);
  assert.doesNotMatch(comparisonHtml, /internal\.json/);
  assert.match(comparisonHtml, /<title>Effex vs NestJS benchmarks<\/title>/);
  assert.match(comparisonHtml, /<h1>Effex vs NestJS<\/h1>/);
});

test("escapes report-specific titles and headings", () => {
  const html = renderReport([], { title: "Comparison <title>", heading: 'Effex & "NestJS"' });
  assert.match(html, /<title>Comparison &lt;title&gt;<\/title>/);
  assert.match(html, /<h1>Effex &amp; &quot;NestJS&quot;<\/h1>/);
});
