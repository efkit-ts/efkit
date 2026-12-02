# @effex/logger-consola

Adapt an existing Consola instance to Effect and `@effex/logger`:

```ts
import { Module } from "@effex/core";
import { UseLogger } from "@effex/logger";
import { makeConsolaLogger } from "@effex/logger-consola";
import { consola } from "consola";

@Module()
@UseLogger(makeConsolaLogger(consola.create({ level: 5 })))
class AppModule {}
```

Effect controls the minimum log level; Consola also applies its own filter.
Set the application's `config.logger.level` for Effect and Consola's level to
`5` to avoid discarding messages accepted by Effect. The adapter does not change
or close the supplied instance; the caller owns its configuration and lifecycle.
Structured annotations, spans and nonempty causes are included when present.
