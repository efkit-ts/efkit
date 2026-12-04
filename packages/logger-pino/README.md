# @efkit/logger-pino

Adapt an existing Pino logger to Effect and `@efkit/logger`:

```ts
import { Module } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { pinoAdapter } from "@efkit/logger-pino";
import pino from "pino";

const logger = pino({ level: "trace" });

@Module()
@UseLogger({ adapter: pinoAdapter({ logger }) })
class AppModule {}
```

`pinoAdapter({ logger }, token?)` returns an adapter definition. It also accepts
`{ inject, useFactory }`, where the factory returns `{ logger }`, to construct
the instance from owner-visible dependencies. Pass the definition to `UseLogger`
to register it, or use its token after providing it separately.
`makePinoLogger(logger)` remains available for direct Effect Logger and Layer use.

Effect controls the minimum log level; Pino also applies its own level filter.
Set the application's `config.logger.level` to configure the Effect minimum.
Set Pino to `trace` to avoid discarding messages accepted by Effect. The adapter
does not change or close the supplied Pino logger or its destination; the caller
owns their configuration and lifecycle.

String messages use Pino's `msg`; other messages are retained in `message`.
Effect's structured annotations, spans, fiber ID, timestamp (`effectTimestamp`)
and nonempty cause are included as fields. Pino controls its own timestamp.
For a synchronous pretty-printing setup, see the
[CLI example](../../apps/example-cli/src/infrastructure/logging/logging.module.ts).
