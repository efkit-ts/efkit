# @efkit/logger

[![npm](https://img.shields.io/npm/v/@efkit/logger/alpha)](https://www.npmjs.com/package/@efkit/logger)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/observability/logger)

A backend-independent logging module. It keeps Effect's logging API and routes
messages through the fixed LoggingService.
Use [`@efkit/logger-pino`](../logger-pino/README.md) or
[`@efkit/logger-consola`](../logger-consola/README.md) for backend adapters.

`UseLogger({ adapter })` accepts a token for a `LoggerAdapter` that is visible
to the application root, or an adapter definition whose provider it registers.
A `LoggerAdapter` is an Effect Logger, so custom adapters can implement
Effect's logger contract directly.
Definitions follow the same `{ token, provider }` pattern as other capabilities:

```ts
import { Module, UseLayer, createToken } from "@efkit/core";
import { UseLogger, type LoggerAdapter } from "@efkit/logger";
import { Logger } from "effect";

const adapter = createToken<LoggerAdapter>("my-logger");

@Module()
@UseLayer(adapter, Logger.make(({ message }) => console.log(message)))
@UseLogger({ adapter })
class AppModule {}
```

Adapter providers and their dependencies acquire before unrelated application
providers. An adapter provider can use a scoped Effect and release resources;
the previous logger is restored before the adapter is released. Definitions
can specify `mergeWithExisting` on `UseLogger`, just like direct loggers.

Configure `UseLogger` or `LoggerModule` once per application: `LoggerModule`
is unique, so a second registration fails at startup. The installed logger serves the whole
application. Separate applications have separate logger installations. Adapter
tokens retain normal module visibility.

`LoggerModule` is root-only (`@Module({ rootOnly: true })`): apply `UseLogger`,
or import `LoggerModule.configure(...)`, on the application root. Bootstrap
rejects any other importer with an error that names both modules. A module
that owns a logger backend therefore builds the adapter and exposes its token
for the root to install:

```ts
import { Module, UseLayer } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { consolaAdapter } from "@efkit/logger-consola";
import { consola } from "consola";

// infrastructure/logging.module.ts: this module builds the logger from its own services.
const logging = consolaAdapter({ logger: consola.create() });

@Module({ visibility: "global" })
@UseLayer(logging.provider)
class LoggingModule {
  static readonly adapter = logging.token;
}

// The composition root installs it.
@Module()
@UseLogger({ adapter: LoggingModule.adapter })
@UseModule(LoggingModule)
class AppModule {}
```

Existing direct Effect logger and Layer forms remain available:

```ts
import { Module } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { Logger } from "effect";

const customLogger = Logger.make(({ logLevel, message }) => {
  console.log(`[${logLevel.toUpperCase()}] ${String(message)}`);
});

@Module()
@UseLogger(customLogger)
class AppModule {}
```

UseLogger composes `UseModule(LoggerModule.configure(options))`. It accepts a
direct Effect Logger, an Effect producing a logger, or a logger Layer. The
explicit module form is `@UseModule(LoggerModule.configure({ logger: customLogger }))`.
For native Effect hosts, `LoggerModule.layer({ logger })` or `{ layer }` provides
the same mechanism.

The options can be a generator that reads services with `yield*`:

```ts
@Module()
@UseLogger(function* () {
  const config = yield* serviceKey(SettingsService);
  return {
    logger: Logger.make(({ message }) => console.log(config.snapshot.app?.name, message)),
  };
})
class LoggingModule {}
```

LoggerModule acquires what the generator reads before installing the provider,
then unrelated application providers acquire. Hooks, capability executions and
finalizers use the installed provider.

LoggingService and all other built-in app service bindings cannot be replaced.
Its `swapProvider(loggerOrSet)` operation swaps only logging sinks and returns the
previous set for optional restoration. Plain injected code can use
`logger.info(...)`, `warn`, `error` and `debug`; optional native code can keep
using Effect.log*. The log level remains caller-owned app/Effect configuration.
No module adds or changes app values.

Previous sinks are replaced unless `mergeWithExisting: true` is requested.
Supplied Layers control their own merging policy. Adapters should not silently
add stricter backend filtering than Effect's minimum log level.

Scoped logger sources may use acquireRelease for initialization/flushing.
LoggerModule restores the previous provider before releasing its owned source;
application resources that depend on the logger release first. Direct instances
are externally owned and are not automatically closed.

Logger.make callbacks write/enqueue synchronously; Effect does not execute
Effects returned from those callbacks. Direct console.log is not monkey-patched.
See the [Pino logger example](../../../examples/example-cli/src/infrastructure/logging/logging.module.ts).
