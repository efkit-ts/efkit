# @efkit/logger-consola

[![npm](https://img.shields.io/npm/v/@efkit/logger-consola/alpha)](https://www.npmjs.com/package/@efkit/logger-consola)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/observability/logger-consola)

Adapt an existing Consola instance to Effect and `@efkit/logger`:

```ts
import { Module } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { consolaAdapter } from "@efkit/logger-consola";
import { consola } from "consola";

@Module()
@UseLogger({ adapter: consolaAdapter({ logger: consola.create({ level: 5 }) }) })
class AppModule {}
```

`consolaAdapter({ logger }, token?)` returns an adapter definition. It also accepts a generator
that reads owner-visible dependencies with `yield*` and returns `{ logger }`. Pass the definition to `UseLogger`
to register it, or use its token after providing it separately.
`makeConsolaLogger(logger)` remains available for direct Effect Logger and Layer use.

Effect controls the minimum log level; Consola also applies its own filter.
Set the application's `app.logger.level` for Effect and Consola's level to
`5` to avoid discarding messages accepted by Effect. The adapter does not change
or close the supplied instance; the caller owns its configuration and lifecycle.
Structured annotations, spans and nonempty causes are included when present.
