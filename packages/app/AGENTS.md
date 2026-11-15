# Application host guidelines

Inherit [package guidelines](../AGENTS.md) and
[repository guidelines](../../AGENTS.md).

## Ownership

- Own `createApplication`, `bootstrap`, application state/options and
  startup/shutdown policy here. Scoped host acquisition lives in `@effex/app/effect`.
- Keep module definitions, providers, metadata, resource scopes, generic
  lifecycle execution and module hook contexts in core.
- Capability/module implementations must not depend on app. Core must not
  re-export host APIs.

## Preserve lifecycle contracts

- `createApplication` snapshots definitions without acquiring resources.
- Accept only app-level `config` and the selected root's typed `module` settings.
  Imports belong in `@UseModule`, never an application `modules` option.
- Pass root configuration only to that root's static `configure`; imported
  modules receive their declaration options.
- Startup order is `configure`, `init`, `start`, `ready`. Validate the full graph
  before acquisition; dependencies initialize first.
- Shutdown order is `stop`, `drain`, `dispose`, `closed`. Reverse module order
  for stop/drain and release dependents before dependencies.
- Attempt every shutdown hook/finalizer, preserve one failure and aggregate
  multiple failures. Roll back initialized modules on partial startup failure.
- Concurrent starts share a Promise. Shutdown shares its result, including
  failure; stopped applications cannot restart.
- Public `get` requires running state. Hook lookups use module-scoped contexts.
- Preserve per-application registry isolation and definition snapshots; later
  writes do not reconfigure running modules, providers or events.
- Startup and shutdown stores are distinct. Application-scoped resources must
  outlive startup's temporary lifecycle scope.
- Preserve direct, Promise, Effect and Promise-of-Effect hook support. The
  `application` host adapter does not propagate caller Effect services into hooks.
