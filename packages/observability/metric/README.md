# @efkit/metric

[![npm](https://img.shields.io/npm/v/@efkit/metric/alpha)](https://www.npmjs.com/package/@efkit/metric)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/observability/metric)

`@efkit/metric` records handler metrics with Effect's `effect/Metric`. Measurements land in the
Effect metric registry, so whichever exporter the application installs (for example
`effect/observability/OtlpMetrics` or `effect/observability/PrometheusMetrics`) exports them as
OpenTelemetry-compatible counters, histograms and gauges. Handlers write no Effect code.

```sh
pnpm add @efkit/metric @efkit/core @efkit/events effect
```

```ts
import { Post } from "@efkit/http";
import { Metric, MetricKind } from "@efkit/metric";

@Metric(MetricKind.Counter, {
  name: "scans_started_total",
  description: "Scans started",
  attributes: { plan: "free" },
})
@Metric(MetricKind.Timer, { name: "scan_duration", stages: ["handle"] })
@Metric(MetricKind.InFlight, { name: "scans_in_flight" })
@Post("/scans")
class StartScanHandler {
  handle() {
    return { started: true };
  }
}
```

## Kinds

| Kind                  | Effect metric                | Records                                                         |
| --------------------- | ---------------------------- | --------------------------------------------------------------- |
| `MetricKind.Counter`  | incremental `Metric.counter` | `1` per completed execution, with `outcome`                     |
| `MetricKind.Timer`    | `Metric.timer` (histogram)   | the execution duration in milliseconds, with `outcome`          |
| `MetricKind.InFlight` | `Metric.gauge`               | `+1` when an execution starts and `-1` when it ends, either way |

`Metric.timer` adds `time_unit: "milliseconds"` and uses Effect's default exponential boundaries
(0.5 ms doubling over 35 buckets). Pass ascending `boundaries` to a timer to replace them.

## Options

- `name`: the exported metric name.
- `description`: the exported description.
- `attributes`: static string attributes added to every measurement.
- `stages`: when omitted, the metric measures the whole lifecycle, from the handler's first
  before stage until the lifecycle closes, failures included. When given, it measures each listed
  stage of the lifecycle the handler runs in separately and adds a `stage` attribute. `"handle"`
  names the handler itself, from the end of the last before stage to the start of the first after
  stage. A stage that fails or is interrupted records `outcome: "failure"`.
- `boundaries`: timer histogram boundaries in milliseconds.

Every measurement carries these attributes, whose names user attributes cannot reuse:

- `handler`: the handler class name.
- `lifecycle`: the running lifecycle's name, `event:<declared event name>` (a route pattern, never
  the concrete path).
- `outcome`: `success` or `failure`, for counters and timers.
- `stage`: the measured stage, when `stages` is set.

## Behavior

`@Metric` is repeatable. The first declaration on a class attaches one handler-scoped
middleware whose hooks use `AnyLifecycle` from `@efkit/events`, so the same decorator works for
HTTP, RPC, messaging, tasks, CLI commands and custom lifecycles. Handlers without `@Metric` run
no metric hooks. Each declaration splits into whole-lifecycle and per-stage instruments once and
creates its Effect metrics once per lifecycle, stage and outcome; executions only update them.

A stage name the handler's lifecycle does not declare is never recorded, and a handler whose
lifecycle declares no `before` stage (a plain `EventModule` without a `lifecycle`) records nothing,
because the run starts in the first `before` stage. Stage hooks run at
`EventPriority.FIRST` and `EventPriority.LAST` among the handler's own middleware, so app-wide
`FIRST` hooks of the first stage run before the measurement starts.

Tests can read the values through `Metric.snapshot` after providing a fresh `Metric.MetricRegistry`.
