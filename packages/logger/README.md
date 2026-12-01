# @effex/logger

A backend-independent logging module. It keeps Effect's logging API and routes
messages through the fixed LoggingService. There is no Pino/backend dependency.
For Pino integration, see [`@effex/logger-pino`](../logger-pino/README.md).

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
