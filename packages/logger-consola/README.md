# @effex/logger-consola

Adapt an existing Consola instance to Effect and `@effex/logger`:

```ts
import { Module } from "@effex/core";
import { UseLogger } from "@effex/logger";
import { consolaAdapter } from "@effex/logger-consola";
import { consola } from "consola";

@Module()
@UseLogger({ adapter: consolaAdapter({ logger: consola.create({ level: 5 }) }) })
class AppModule {}
```

`consolaAdapter({ logger }, token?)` returns an adapter definition. It also accepts
`{ inject, useFactory }`, where the factory returns `{ logger }`, to construct
the instance from owner-visible dependencies. Pass the definition to `UseLogger`
to register it, or use its token after providing it separately.
`makeConsolaLogger(logger)` remains available for direct Effect Logger and Layer use.

Effect controls the minimum log level; Consola also applies its own filter.
Set the application's `config.logger.level` for Effect and Consola's level to
`5` to avoid discarding messages accepted by Effect. The adapter does not change
or close the supplied instance; the caller owns its configuration and lifecycle.
Structured annotations, spans and nonempty causes are included when present.
