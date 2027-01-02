---
title: Logging, health and metrics
description: Configure application logging, register health checks and record handler metrics.
---

## Logging

`@efkit/logger` installs an Effect logger for one application. Register
`UseLogger` on the application root and choose an adapter:

- **Pino:** `pinoAdapter` from [`@efkit/logger-pino`](/api/logger-pino/).
- **Consola:** `consolaAdapter` from
  [`@efkit/logger-consola`](/api/logger-consola/).

`UseLogger` also accepts an Effect logger or layer directly.

```ts
import { Module } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { pinoAdapter } from "@efkit/logger-pino";
import pino from "pino";

@Module()
@UseLogger({ adapter: pinoAdapter({ logger: pino({ level: "trace" }) }) })
class AppModule {}
```

For Consola, choose it instead of the Pino registration:

```ts
import { Module } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { consolaAdapter } from "@efkit/logger-consola";
import { consola } from "consola";

@Module()
@UseLogger({ adapter: consolaAdapter({ logger: consola.create({ level: 5 }) }) })
class AppModule {}
```

Effect's `app.logger.level` and Consola's level both filter messages. The
supplied Consola instance remains application-owned.

## A custom adapter

The logger adapter is an Effect `Logger`: `UseLogger` accepts one directly,
or its Layer. A custom logger can wrap Effect's console logger:

```ts
import type { LoggerAdapter } from "@efkit/logger";
import { Module } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { Logger } from "effect";

const TimestampedLogger: LoggerAdapter = Logger.make(({ message, logLevel }) => {
  globalThis.console[logLevel.label.toLowerCase()](`[${new Date().toISOString()}] ${message}`);
});

@Module()
@UseLogger({ adapter: TimestampedLogger })
class AppModule {}
```

`LoggerAdapter` is Effect's `Logger` type. See
[Write your extension](/extensions/write-your-extension/) for how a module
resolves an adapter.

The [CLI example](https://github.com/efkit-ts/efkit/tree/main/examples/example-cli)
configures a Pino adapter. See the [`@efkit/logger` reference](/api/logger/)
for registration options.

## Health

`@efkit/health` registers explicit health services and can mount health,
liveness, and readiness routes on `@efkit/http`. The host supplies the HTTP
server. Checks use existing service instances and do not start providers on
demand.

Register a named service check and an additional readiness probe. Replace
the sample database check with a check of your existing connection:

```ts
import { Module, serviceKey, UseLayer, type ModuleContext } from "@efkit/core";
import { HealthProbes, UseHealth, UseHealthService, type HealthService } from "@efkit/health";

class Database {
  async ping() {
    return true; // Check the existing database connection here.
  }
}

class DatabaseCheck implements HealthService {
  readonly name = "database";

  constructor(private readonly database: Database) {}

  health() {
    return this.database.ping();
  }
}

@Module()
@UseLayer(Database)
@UseLayer({
  token: DatabaseCheck,
  *use() {
    return new DatabaseCheck(yield* serviceKey(Database));
  },
})
@UseHealthService({ service: DatabaseCheck })
@UseHealth(undefined, { path: "/health", livePath: "/live", readyPath: "/ready" })
class AppModule {
  onStartupStart(module: ModuleContext) {
    module.get(HealthProbes).add(() => {
      if (process.env.MAINTENANCE_MODE === "true") throw new Error("Maintenance mode");
    });
  }
}
```

Provide an HTTP server layer in the host, as in
[HTTP](/capabilities/http/). Then request:

- `GET /health`: JSON status and named service results; `200` when healthy,
  `503` if a check or probe fails.
- `GET /live`: `200 ok` without running checks.
- `GET /ready`: `200 ok` when ready, or `503 not ready` if readiness,
  a check or a probe fails.

The default paths are `/health`, `/health/live` and `/health/ready`.
Services may return a boolean, a Promise or an Effect; probes return void, a
Promise or an Effect and signal failure by throwing or failing. Probes affect
the aggregate status without adding a named service result.

In a start or execute hook, `module.get(HealthProbes).add(probe)` registers a
probe for that application, and `module.get(HealthProbes).check()` returns an
Effect of the aggregate report.

The [health guide](https://github.com/efkit-ts/efkit/tree/main/packages/observability/health)
shows service and route registration. See the
[`@efkit/health` reference](/api/health/).

## Metrics

`@efkit/metric` records handler metrics with Effect's `Metric` module. Add
`@Metric` to a handler class of any capability; each declaration picks a kind:

- `MetricKind.Counter`: counts executions, with an `outcome` attribute of
  `success` or `failure`.
- `MetricKind.Timer`: a histogram of durations in milliseconds, with
  `outcome`. `boundaries` replaces the default buckets.
- `MetricKind.InFlight`: a gauge of executions currently running.

```ts
import { Post } from "@efkit/http";
import { Metric, MetricKind } from "@efkit/metric";

@Metric(MetricKind.Counter, { name: "scans_started_total", attributes: { plan: "free" } })
@Metric(MetricKind.Timer, { name: "scan_duration", stages: ["handle"] })
@Metric(MetricKind.InFlight, { name: "scans_in_flight" })
@Post("/scans")
class StartScanHandler {
  handle() {
    return { started: true };
  }
}
```

Without `stages`, a metric measures the handler's whole lifecycle, failures
included. With `stages`, it measures each listed stage of the handler's
lifecycle separately and adds a `stage` attribute; `handle` is the handler
itself. Every measurement also carries `handler` (the class name) and
`lifecycle` (`event:` followed by the declared route or event name).

Metrics go to the Effect metric registry. Install an Effect exporter, such as
`OtlpMetrics` or `PrometheusMetrics` from `effect/observability`, in the host
to export them. See the [`@efkit/metric` reference](/api/metric/).
