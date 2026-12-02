# @effex/logger

A backend-independent logging module. It keeps Effect's logging API and routes
messages through the fixed LoggingService. There is no backend dependency.
Use [`@effex/logger-pino`](../logger-pino/README.md) or
[`@effex/logger-consola`](../logger-consola/README.md) for backend adapters.

`UseLogger({ adapter })` accepts a token for an owner-visible `LoggerAdapter`, or
an adapter definition whose provider it registers. A `LoggerAdapter` is an Effect
Logger, so custom adapters can implement Effect's logger contract directly.
Definitions follow the same `{ token, provider }` pattern as other capabilities:

```ts
import { Module, UseLayer, createToken } from "@effex/core";
import { UseLogger, type LoggerAdapter } from "@effex/logger";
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

Configure `UseLogger` or `LoggerModule` only once per application, even when
different modules configure it; multiple registrations fail at startup. The
installed logger serves the whole application. Separate applications have
separate logger installations. Adapter tokens retain normal module visibility.

Existing direct Effect logger and Layer forms remain available:

```ts
import { Module } from "@effex/core";
import { UseLogger } from "@effex/logger";
import { Logger } from "effect";

const customLogger = Logger.make(({ logLevel, message }) => {
  console.log(`[${logLevel.toUpperCase()}] ${String(message)}`);
});

@Module()
@UseLogger(customLogger)
class AppModule {}
```

UseLogger composes `UseModule(LoggerModule.configure(() => options))`. It accepts a
direct Effect Logger, an Effect producing a logger, or a logger Layer. The
explicit module form is `@UseModule(LoggerModule.configure(() => ({ logger: customLogger })))`.
For native Effect hosts, `LoggerModule.layer({ logger })` or `{ layer }` provides
the same mechanism.

Factories can use ordinary DI/config reads:

```ts
@Module()
@UseLogger({
  inject: [SettingsService],
  useFactory: (config: SettingsService) =>
    Logger.make(({ message }) => console.log(config.app.name, message)),
})
class LoggingModule {}
```

LoggerModule acquires only its declared factory dependencies before installing
the provider, then unrelated application providers acquire. Hooks, capability
executions and finalizers use the installed provider.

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
See the [Pino logger example](../../apps/example-cli/src/infrastructure/logging/logging.module.ts).
