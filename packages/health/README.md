# @effex/health

`@effex/health` aggregates explicitly registered health services and adds health,
liveness, and readiness routes to the application's existing `@effex/http` server.
It does not create a listener or start providers on demand.

```sh
pnpm add @effex/health
```

```ts
import type { HealthService } from "@effex/health";
import { Module, UseModule } from "@effex/core";
import { UseHealth, UseHealthService } from "@effex/health";

class SomeHealthService implements HealthService {
  readonly name = "database";

  health() {
    return true; // Check an existing dependency here.
  }
}

@Module()
@UseHealthService({ service: SomeHealthService })
class SomeModule {}

@Module()
@UseModule(SomeModule)
@UseHealth({ path: "/health" })
class AppModule {}
```

`HealthService` is an abstract contract exported by `@effex/health`. Services may
implement it without extending it. It requires a nonempty `readonly name` string
and a `health()` method returning `boolean`, `PromiseLike<boolean>`, or an Effect
of boolean. The name is used exactly as the response property key. Duplicate
names fail at startup.

`UseHealthService` binds the service through ordinary constructor DI in its owning
module. Existing explicit `UseLayer` bindings are reused. The decorator imports
the application-local registry but does not mount routes or require an HTTP server.
Unregistered services and module `health()` methods are not discovered.

- `GET /health` returns a JSON report of registered services. It returns `200`
  when all checks pass and `503` when any check returns false or fails.
  Checks run on existing service instances after startup.
- `GET /health/live` returns `200 ok` without running probes.
- `GET /health/ready` waits for `ApplicationReadiness` when the host supplies it.
  Without that service, readiness depends on service checks and probes. Checks run in
  registration order on every readiness request. A failed Effect, rejected
  Promise, or thrown error returns `503 not ready` without including error
  details in the response. Interrupting the request cancels the check.

`HealthModule` and its registry are global within one application, not across
applications. Multiple feature registrations and endpoint mounts share that one
registry. Repeating a service declaration in the same module or importing its
module twice does not duplicate checks. Registering the same service class under
different module owners fails composition. Mounts must have distinct paths,
including liveness and readiness paths; ordinary HTTP route validation rejects
collisions.

The example returns:

```json
{
  "status": "healthy",
  "services": {
    "database": { "status": "healthy" }
  }
}
```

False results, thrown errors, rejected Promises, and failed Effects mark only
that service unhealthy. Other checks still run. Errors are logged without
their private details. Interrupting the request cancels Effect checks and
releases request-scoped resources. Effects run with their owning module's
settings and dependencies.

## Ordinary HTTP registration

Use the exported `HealthController` directly instead of the shorthand:

```ts
import { Module, UseModule } from "@effex/core";
import { HealthController } from "@effex/health";
import { UseHttp } from "@effex/http";

@Module()
@UseModule(SomeModule)
@UseHttp({ server: { url: "/health" }, handlers: [HealthController] })
class AppModule {}
```

This mounts only the JSON report. `HealthController` declares `GET /`, so the
standard HTTP prefix produces `/health/`, whereas `UseHealth` mounts the exact
`/health` path. Both use the same readiness gate and registry. If no feature
registers a health service, explicitly import `HealthModule` with `UseModule`
to provide the empty registry.

## Additional probes

`UseHealth({ path, livePath, readyPath, probes })` configures the routes. A
`HealthProbe` returns `void`, `Promise<void>`, or an `Effect<void, unknown>`.
Resolve any probe dependencies during the normal application lifecycle and
check the existing resources. Register probes that need acquired resources
through the application-local `HealthRegistry` at `HealthProbes`. For example,
after composition, `app.get(HealthProbes).add(probe)` adds a probe to the
current application. Other instances of the same root module are unaffected.

Additional probes also affect the aggregate status but do not add service names
to the report. `HealthRegistry.check()` returns the same aggregate report.
`HealthModule` provides the `HealthOptions` token for the resolved options.
Use `UseHealth` to register the routes as well.

## Migration from module checks

Move each module's `health()` method to a named `HealthService` and register it
with `UseHealthService`. The former core `ModuleHealth` contract and automatic
module-method discovery are removed. Lifecycle hooks remain on modules, where
they can initialize the same injected dependencies checked by health services.
