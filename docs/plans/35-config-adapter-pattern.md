# Config adapter pattern plan

> For the agent shipping roadmap item 35. Kind: procedure.

Make application configuration a root-module capability and document it as a
core capability. The roadmap item is [35. Config adapter
pattern](../roadmap.md); build on item 36, which supplies `rootOnly` and
`unique: true`.

## Facts

- The settings types live in `packages/core/src/types/configuration.ts`:
  `ApplicationHostSettings` has `name?`, `environment?`, `timezone?`,
  `locale?`, and `logger?` with `level?` and `format?`;
  `ApplicationHostConfig` wraps it as `app`; `ApplicationSettings` is
  `ApplicationHostConfig & Partial<ApplicationModuleSettings>`.
- `ApplicationConfig` is `Context.Reference<ApplicationSettings>` in
  `packages/core/src/services/application-config.ts`.
- `ConfigService` lives in `packages/core/src/services/config-service.ts`
  with `static readonly key = Context.Service<ConfigService,
  ConfigService>("efkit/ConfigService")`, a `pending` symbol, a
  `ModuleSetting` view `{ module, key, value }` for module-owned settings,
  and `context()` that adds `ApplicationConfig` and the `ConfigService` key;
  a module-scoped service carries only its snapshot. Settings validation is
  `snapshotConfig` in `packages/core/src/configuration/snapshot-config.ts`
  with the locale, logger, and timezone checks.
- `createApplication` is in
  `packages/app/src/bootstrap/create-application.ts`; it accepts
  `options?: ApplicationOptions | Effect<...>`, and omitted settings
  inherit the ambient `ApplicationConfig`.
- The adapter machinery to reuse is `resolveAdapter` in
  `packages/core/src/providers/resolve-adapter.ts`, which throws when a use
  selects no adapter and hands the resolved adapter token to the module.
- The decorator shape is decided:
  `@UseConfig({ adapter?, schema?, use })`, root-only and `unique: true`.
  Omitting `adapter` selects a builtin Dotenv adapter; `adapter.load()`
  returns the raw values as an Effect; `schema` validates the raw values
  before `use` runs and throws on failure; the `use` provider resolves the
  raw config service and the current `ApplicationConfig` and returns the
  merged `ApplicationSettings` via a `merge(app, fn)` helper.
- Merge semantics are decided: `createApplication` keeps its options
  argument, and the config module's merged settings override them — options
  become defaults. The deep merge is a helper exported from
  `packages/utils` (es-toolkit `1.53.2` is already a utils dependency) and
  reused wherever another module hand-rolls a deep merge.
- Documentation is decided: a docs-site capability page beside the existing
  capability pages covers `ConfigService`, `ApplicationConfig`, module
  settings keys, and `@UseConfig`; the capability pages live in
  `apps/docs/src/content/docs/capabilities/` and the sidebar group is in
  `apps/docs/astro.config.mjs`.
- `@efkit/config` (`packages/config`) stays development-only; platform
  secret managers are extensions under item 33.

## Steps

1. **Add the contract.** In core, add `ConfigAdapter` (a `load` returning
   the raw values as an Effect) and the builtin Dotenv adapter, resolved
   with `resolveAdapter` when the decorator omits one.

2. **Add `@UseConfig`.** Implement the decorator on the root module with
   `adapter?`, `schema?`, and the `use` provider generator; mark the module
   `rootOnly` and `unique: true`. A schema failure or adapter failure fails
   startup during init and never produces silently empty settings.

3. **Merge semantics.** Export the deep-merge helper from `packages/utils`
   and use it in `use`; keep `createApplication` options as defaults the
   merged settings override, and pass the merged result through
   `snapshotConfig` validation.

4. **Document the core capability.** Write the capability page and add it to
   the sidebar's Capabilities group.

5. **Test.** Cover the builtin and custom adapters, the schema rejection
   path, merge precedence and deep merge, validation of merged values,
   adapter failure at startup, the options override path, the
   `unique: true` sibling rejection, and module-scoped `ConfigService` reads
   after init, in `packages/core/test` and `packages/app/test`.

6. **Close.** Remove the roadmap item when it ships and delete this plan
   file.
