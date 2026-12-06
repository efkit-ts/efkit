---
"@efkit/app": minor
"@efkit/cache": minor
"@efkit/compiler": minor
"@efkit/config": minor
"@efkit/core": minor
"@efkit/events": minor
"@efkit/http": minor
"@efkit/rpc": minor
"@efkit/schema": minor
"@efkit/schema-cli": minor
"@efkit/tasks-agenda": minor
"@efkit/tasks-bullmq": minor
---

BREAKING: entrypoints export only what an application, adapter or sibling package uses.

- `@efkit/app` no longer re-exports `ConfigService`, `LoggingService`, `SettingsService`, `ModuleInfo`, `ModuleContext` and `ApplicationSettings`. Import them from `@efkit/core`.
- `@efkit/core` removes `isConfigurable` and the `Injected` type. `@efkit/core/runtime` removes `snapshotModuleOptions` and `traceEffect`.
- `@efkit/events` removes the unused `EventMiddleware` type.
- `@efkit/http` removes `HttpSseMiddleware`, which `@Sse` attaches itself.
- `@efkit/rpc` removes `listenHttp`, `schemaCall` and the `RpcSchema` type.
- `@efkit/schema` removes `parsePayload`; `decode` is the public decoder.
- `@efkit/schema-cli` removes `GeneratedFile`, `SchemaGenerator` and `SchemaType`.
- `@efkit/cache` and `@efkit/compiler` stop exporting one internal type each. `@efkit/tasks-agenda` and `@efkit/tasks-bullmq` stop re-exporting `JsonRegistry` and `TaskAdapter`.

`@efkit/config/ts-config.json` now reports unreachable code as errors (`allowUnreachableCode: false`).
