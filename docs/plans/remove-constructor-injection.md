# Remove Effex constructor injection

**Status:** Implementation plan, not an instruction to start implementation.
Repository inventory: `3087e43`, with separate Tasks work in progress. This plan
does not depend on Tasks or Database. Read it end to end before changing source.

**Execution handoff:** Start the implementation session in a new isolated
worktree at the intended committed revision and attach this file as its
instructions. The plan can stay in the original checkout; it does not need
to be committed or copied to the implementation worktree.

## Result to deliver

Remove both compiler-inferred and explicit Effex constructor injection in one
breaking change. Keep JavaScript constructors. An Effex **class binding**
constructs with zero arguments and binds dependencies after construction.
An **explicit factory binding** can take dependencies and call `new` itself.
There is no compatibility flag, alternate constructor resolver, or mixed-version
build contract.

| Use case                                                                                                | Target                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compile-time-known class dependency in an Effex-owned instance method                                   | `yield* serviceKey(Token)` in a generator method or an `Effect.gen` inside the method. Still plan and bind it in the constructing module's scope. |
| Plain sync/Promise API, constructor invariant, external class, or non-class token used to build a value | `{ token, inject, useFactory }`, with explicit constructor arguments if needed. Keep ordinary constructors in those classes.                      |
| Native scoped acquisition                                                                               | Keep `{ token, inject, useEffect }` and native Layers. Do not interpret an Effect or generator returned by `useFactory` as acquisition.           |
| Module options assembled from services                                                                  | Keep synchronous configured-module factories and `LazyOptions`. Resolve them once per registration in the importer's scope, before init.          |
| Runtime-generated class with a token not expressible as a compiled class key                            | Use the existing `methodDependency` binding, as specified for generated routes and chains below.                                                  |

Preserve `UseLayer`, `useClass`, handler/middleware class identity, module
visibility, factory/value/effect provider bypass, native keys, `methodDependency`,
the compiler's `serviceKey` transform, and standard decorator lowering. A
factory-built, value-bound, or manually constructed object does not get
automatic instance key or decorator method bindings. Don't move reads into
constructors/initializers, add a container lookup to the dispatch path, make
business methods Effectful solely to replace wiring, or change the compiled event
dispatch implementation.

## 0. Preflight and baseline

1. Use Node 24.11+ on 24.x or Node 26+, and pnpm 12.23.0. Read
   [repository](../../AGENTS.md), [package](../../packages/AGENTS.md),
   [core](../../packages/core/AGENTS.md), [compiler](../../packages/compiler/AGENTS.md),
   [app](../../packages/app/AGENTS.md), [events](../../packages/events/AGENTS.md),
   and [example](../../apps/AGENTS.md) guidance. Read `node_modules/effect/AGENTS.md`
   completely and follow relevant links before editing Effect code. No dependency,
   lockfile, package entrypoint, scaffold layout, or Effect version change is needed.
   Restore dependencies with `pnpm install --frozen-lockfile` only if a required
   command fails because its dependencies are missing.
2. Record the original checkout path, the implementation checkout path,
   `git worktree list --porcelain`, and the implementation's starting commit.
   The implementation checkout must be distinct and initially clean. Use the
   host's approved worktree isolation flow if not already isolated. Do not run
   pnpm scripts, linters, formatters, or tests in the original checkout. In
   particular, `pnpm check` runs a workspace-wide `--fix` lint, and tests and
   builds can write generated files or `dist` outputs.
3. Before editing, pin `base` to the clean implementation checkout's HEAD.
   Create a second, detached checkout from that same commit for baseline gates
   and paired benchmarks. For a terminal runner with worktree creation allowed,
   run this from the isolated implementation root:

   ```sh
   base=$(git rev-parse HEAD)
   reference_parent=$(mktemp -d "${TMPDIR:-/tmp}/effex-ctor-di-baseline.XXXXXXXX")
   reference="$reference_parent/reference"
   git worktree add --detach "$reference" "$base"
   printf 'Baseline commit: %s\nBaseline checkout: %s\n' "$base" "$reference"
   ```

   Install locked dependencies separately in each isolated checkout if missing;
   never share built workspace outputs or symlink the original `node_modules`.
   Run all commands below from the root of the indicated checkout. Choose
   `3087e43` only for execution against that revision; if Tasks has landed in
   the intended base, use its committed revision in **both** checkouts and
   re-inventory. Do not carry uncommitted changes between checkouts or measure
   historical Tasks runs as this change's baseline.

4. Check live references before migrating. Use the workspace search (including new
   files if any) as well as the tracked-file commands below. Partition constructors
   into actual class bindings, explicit factory/value instances, and ordinary
   objects. Trace registration, not just class names or `Function.length`.
   Check runtime-created registrations and generated example/template code too.
   If Tasks is in the base, re-read `create-provider-plan.ts`, `plan-providers.ts`,
   `effect-runtime-session.ts`, and `contracts/abstracts/di-container.ts` in
   core: preserve staged registration and any reader overlay.

   ```sh
   git grep -nE 'defineInjection|effex:constructor|InjectionDefinition|coreMetadata\.injection|__effexDependencies' -- packages apps README.md
   git grep -nE 'constructor[[:space:]]*\(' -- ':(glob)packages/**/src/**/*.ts' ':(glob)apps/**/src/**/*.ts' ':(glob)apps/benchmark/suite/**/*.ts'
   git grep -niE 'constructor|defineInjection|inferr(ed|ence|ing)' -- '*.md' apps/benchmark/suite ':!docs/plans/remove-constructor-injection.md'
   ```

5. In the untouched baseline checkout, run `pnpm build && pnpm check` and
   `pnpm --filter @effex/benchmark test` once before modifying code. This also
   baselines the focused suites used below. Record the results and any failure
   before proceeding; use the focused commands to distinguish unrelated
   baseline failures from migration blockers. If `--fix` modifies baseline
   source, do not benchmark the modified source or copy the fixes into the
   implementation. Establish a clean baseline before continuing.
6. Prepare the **same test-only benchmark patch in both checkouts** as described
   below. Apply it against the intact baseline runtime/compiler first and run
   `pnpm --filter @effex/events bench:bus` once to prove the harness works.
   Keep the reference checkout unchanged after that. Record paired measurements
   only after the candidate passes the functional gates.

### Matched benchmark harness

Edit [event-bus.bench.test.ts](../../packages/events/test/event-bus.bench.test.ts)
once before the migration and apply that exact edit to both checkouts. Remove
the constructor control and its alternation, not the registered plain/key or
literal/pattern/miss scenarios. Preserve 30 x 200 timed operations for registered
plain and five repetitions of 10 x 1,000 for the bound key, using the existing
warmup helper; print the median of those five key samples. The dispatch workload,
expected results, and warmup must be identical across the two runtimes.

Add one measured `bootstrap` + `shutdown` scenario in the same file to cover
planning and instance binding. Declare one synthetic module with 128 distinct
zero-argument class providers at fixture setup. Give each a method binding
and a key binding to **different** shared tokens so the pre-change runtime
can run it. Use the existing test-only fact pattern and `methodDependency`.
Check both bound values on a representative instance outside timing.
Time only bootstrap and shutdown of that root with the shared median helper,
10 operations per sample and 30 samples. Label the result synthetic startup and
shutdown, not isolated dependency-planner timing. Do not measure fixture
declaration, modify the harness differently per checkout, or change the event
bus to meet the benchmark.

Work in this order: migrate consumers while both paths exist; switch compiler
and runtime together; finish gates and docs. Until the switch, keep an explicit
zero-argument constructor on migrated derived class bindings such as
`GreetCommand` (`constructor() { super(); }`). The old analyzer rejects an
implicit inherited constructor even if its base takes no arguments. Remove
such temporary no-op constructors at the switch, not any constructor that does
real work. Do not leave an intermediate state where a source consumer still
needs removed metadata.

If the inventory finds a new constructor-dependent class, apply the table above.
Stop and report only if a real constraint cannot be preserved with those
options, an edit conflicts with someone else's work, or a required gate is
blocked after a targeted retry. Do not silently expand the API or waive a gate.

## 1. Migrate production consumers

### Generated library classes

The root [library build](../../tsdown.config.ts) and
[Vitest config](../../vitest.config.ts) use `tsrsTransform()`, not the dependency
transform. Do not add a compiler pass to make these classes work. Keep route
planning, instance ownership, and instance dispatch unchanged.

| Current constructor consumer                                                                                                                                                                                                                         | Exact migration                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Apollo](../../packages/graphql-apollo/src/services/apollo-http-handlers.ts), [Yoga](../../packages/graphql-yoga/src/services/yoga-http-handlers.ts), and [tRPC](../../packages/rpc-trpc/src/services/trpc-http-handlers.ts) generated HTTP handlers | Remove the constructor and `defineInjection`. Keep each local class, `On` registration, path/method, return value, and adapter token. Inside `handle`, use `readAdapter(this).handle(context.request)`. Immediately after the class define `const readAdapter = methodDependency(Handler.prototype.handle, token)` using the actual local class name, before returning/registering it. Use the extension import; leave adapter providers and transport ownership unchanged. |
| [Event chains](../../packages/events/src/events/create-chain-handler.ts)                                                                                                                                                                             | Keep `createChainHandler(...tokens)` and the existing type-level checks. Replace the custom constructor with method bindings for the step tokens. Preserve bootstrap validation and ordered execution as detailed below.                                                                                                                                                                                                                                                    |

For chains:

- Keep the front-door empty/non-class check and the `${step.name} must provide a
  handle method` check for resolved instances. That second check belongs to
  acquisition, **not** to the first event. A `useFactory` or `useValue` binding
  can supply a malformed value despite the class token's type.
- Extend the existing
  [method dependency helper](../../packages/core/src/decorators/method-dependency.ts)
  with one optional validation callback `(value: T) => void`. Call it in `bind`
  before storing the value; preserve its thrown error and leave two-argument
  callers unchanged. Do not add a binder API or metadata key. Register one reader
  per step **in input order**, including repeated tokens; check the same instance
  shape as the old chain constructor at bind time.
- Keep the chain's existing Effect execution loop and `invoke` in the same event
  fiber. On first execution, cache the readers' ordered resolved values in a
  private instance field after all reads succeed. Subsequent executions iterate
  that array, not the readers. There is no per-dispatch step plan allocation,
  provider lookup, or change to step failure/interruption behavior. Do not cache
  event input, results, or failures.
- Prove the existing order, type errors, original failure identity, finalization,
  and interruption assertions in [chain.test.ts](../../packages/events/test/chain.test.ts).
  Add a negative case with a factory/value for a step whose instance lacks
  `handle`; startup rejects before an event executes. Include a repeated step in
  the order assertion or a focused case; each occurrence runs in order.

### First-party applications and diagnostics

| Current consumer                                                                                                                                                                                                                                                                                                                                                                                                                  | Target wiring                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [CreateModule](../../apps/effex/src/modules/create/create.module.ts)                                                                                                                                                                                                                                                                                                                                                              | Replace `UseLayer(CreateService)` with an explicit factory injecting `FileWriter` then `TemplateRenderer`. Keep `CreateService`'s constructor, Promise API, and direct tests.                                                                                                                                                                                                                                                                                                                            |
| [FilesystemModule](../../apps/effex/src/infrastructure/filesystem/filesystem.module.ts)                                                                                                                                                                                                                                                                                                                                           | Replace `useClass` for `CapabilitySelector`, `ModuleScaffolder`, and `TypeGenerator` with factories constructing `TerminalCapabilitySelector(Prompter)`, `TemplateModuleScaffolder(FileWriter, TemplateRenderer, Installer)`, and `DefaultTypeGenerator(SchemaSource, FileWriter)` respectively. Match original argument order and keep the abstract tokens and ordinary APIs. Leave zero-argument and existing factory registrations unchanged.                                                         |
| [Create](../../apps/effex/src/modules/create/presentation/handlers/create.handlers.ts), [module add](../../apps/effex/src/modules/module-add/presentation/handlers/module-add.handlers.ts), [feature add](../../apps/effex/src/modules/feature-add/presentation/handlers/feature-add.handlers.ts), [type generation](../../apps/effex/src/modules/type-generate/presentation/handlers/type-generate.handlers.ts) command handlers | Replace injected fields with keys for their current dependencies inside the existing Effect body, or wrap the type-generation delegation in `Effect.gen`. Keep the `handle` Effect contract, decorators, lazy Promise thunk, and installer condition. In [process.test.ts](../../apps/effex/test/process.test.ts), construct no-arg handlers and supply fakes with `Effect.provideService(serviceKey(Token), fake)` for its direct invocation case. Do not turn that fixture into a compiler simulation. |
| [Example CLI greeting](../../apps/example-cli/src/modules/greeting/greeting.module.ts), [command](../../apps/example-cli/src/modules/greeting/presentation/commands/greet.commands.ts), and [event handler](../../apps/example-cli/src/modules/greeting/presentation/handlers/greet.handlers.ts)                                                                                                                                  | Bind `GreetingService` with a factory injecting `GreetingRepository` (application layer cannot import Effex or Effect). Keep its synchronous `execute` and the settings-driven repository factory. In `GreetCommand.execute`, read `SettingsService` and `GreetingService` by key; in `GreetHandler` keep the Effect return shape and read the service inside it.                                                                                                                                        |
| [Example uWS POST greeting](../../apps/example-uws/src/modules/greeting/presentation/handlers/post-greeting.handlers.ts)                                                                                                                                                                                                                                                                                                          | Use the same key read as the [GET handler](../../apps/example-uws/src/modules/greeting/presentation/handlers/get-greeting.handlers.ts). Preserve the payload, status, response body, and route/schema metadata. Keep the service itself synchronous.                                                                                                                                                                                                                                                     |
| [Benchmark DI fixture](../../apps/benchmark/suite/di-effex.ts)                                                                                                                                                                                                                                                                                                                                                                    | Remove `defineInjection`; declare an explicit `UseLayer` factory on `Root` for `Resolve`, with `inject: [DIContainer]`. Leave the handler's constructor, resolution loop, verification, context audit, and dispatch workload unchanged. The benchmark app uses the tooling profile and must not require key emission.                                                                                                                                                                                    |

The [health handlers](../../packages/health/src/decorators/use-health.ts),
[Kafka publisher](../../apps/example-kafka/src/modules/orders/orders.module.ts),
and manually constructed transport/host/resource classes are not removal targets:
they already receive arguments explicitly. In particular, a class can still be
a handler/metadata identity and the token of an explicit factory for that handler.

Run the relevant existing suites after this step and again after removal:

```sh
pnpm exec vitest run packages/events/test/chain.test.ts packages/graphql-yoga/test packages/rpc-trpc/test packages/health/test packages/retry/test apps/effex/test/process.test.ts apps/example-cli/test apps/example-uws/test
pnpm typecheck
```

Keep the existing backend setup for tests. Do not add a new live service or
spawn the uWS example server as a smoke gate. Apollo has no separate runtime
suite; verify its migration by typecheck/build and report Yoga/tRPC as the
exercised generated-route cases. The unregistered example `GreetHandler`
is typechecked, not executed.

## 2. Transfer behavioral coverage before deleting the old path

### Runtime fixtures

Default Vitest only lowers decorators. For method-level tests that intentionally
test key binding, use the existing
[serviceFacts fixture helper](../../packages/app/test/support/service-facts.ts)
and the emitted two-argument form `serviceKey(Token, this)`, or the existing
local `Object.defineProperty` pattern in a core unit test. Do not write compiler
facts by hand in production. For test-only symbol dependencies or classes whose
regular API/constructor the test exercises, use explicit factories and preserve
the fixture's scope and binding kind where it matters. Use a method dependency
or a class-keyed fixture for an auto-constructed module; do not replace the
module provider with a factory just to fix a test.

| Source                                                                                                                                                                 | Keep these behaviors when removing constructor setup                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [App runtime](../../packages/app/test/runtime.test.ts), [Effect](../../packages/app/test/effect.test.ts), and [handoff](../../packages/app/test/handoff.test.ts) tests | Keep failure-before-use, sibling/owner restrictions, shared access, capability handoff, container view isolation, dynamic registration, disposal, and rollback assertions. Supply the same dependency to the same owner. Use facts for tests of actual implicit class registration and explicit factories for fixtures that only need a constructed instance.                                                              |
| [Module configuration](../../packages/app/test/module-configuration.test.ts)                                                                                           | Construct the test `Handler` via a factory injecting the existing symbol `Cache`, still declared through init. Preserve one acquire/dispose and one module hook per stage despite repeated uses.                                                                                                                                                                                                                           |
| [Staged runtime](../../packages/core/test/staged-runtime.test.ts)                                                                                                      | Replace the counted constructor fact for `Needed` with a counted service-dependency fact; keep the two-plan demand, one fact evaluation, reuse of the plan cache, and unrelated invalid class check. Convert named init fixture dependencies to facts or method bindings. Preserve rejection of dependencies first declared by that init, before class construction/hook invocation; update the diagnostic text in step 3. |
| [Class service tests](../../packages/app/test/class-service.test.ts)                                                                                                   | Replace the mixed constructor/method/key fixture with both a method binding and `serviceKey` reading the same class token, plus a method-only token. Assert both access paths receive the same instance, order of distinct dependency acquisition, and one acquisition. Keep owner visibility, inheritance, two-app isolation, method-only, and factory-unbound cases.                                                     |
| [Events](../../packages/events/test/events.test.ts) and [HTTP](../../packages/http/test/http.test.ts) tests                                                            | Replace `defineInjection` for repo, upload/storage, and users fixtures with explicit factories or method bindings. Keep the same event/error-handler/middleware class identity and registration owner, including a factory instance used via a handler registration. Do not drop lifecycle/scoping/cleanup assertions.                                                                                                     |

In [chain.test.ts](../../packages/events/test/chain.test.ts), remove the
`defineInjection` on `AddOffset`. Register it with an explicit factory
injecting `Seed` and calling `new AddOffset(seed)`. This keeps the Promise
step in the mixed sync/Promise/generator chain rather than changing the coverage.

### Compiler fixtures

Use the real [compiler test harness](../../packages/compiler/test/compiler.test.ts).
Temporary fixture source is compiled with the dependency plugin, but library
sources in the bundle are not. Don't replace compiled tests with simulated
facts. Use `invoke` where a fixture manually consumes a changed generator; don't
change the expected value to a generator object. Retain the fixture's lifecycle
and error assertions.

- Convert the constructor-based cases that prove distinct behavior: runtime-selected
  provider (both Rolldown and tsdown), class replacements (transparent and
  replacement with its own facts), custom wrapper/direct decorator aliases,
  middleware inheritance, sync/async generator handlers, bootstrap and logger
  hooks, native Layer bridge, root settings/hooks, dynamic registration,
  application-layer composition, and no-reflection integration. Use `serviceKey`
  for valid class dependencies; keep `useFactory`/`useEffect` where the fixture
  intentionally uses erased or non-class inputs. `AppModule` lifecycle dependencies
  must still be resolved in the app/module scope, not the handler's scope.
- Keep tests that pass value/factory/effect instances with required JS constructor
  arguments. Remove assertions about the inferred token kind and explicit
  override; those describe the mechanism being deleted. In their place add a
  compiled case that rejects a required-argument class binding before calling
  the constructor or reaching readiness, and succeeds for the same class when
  registered with an explicit factory. Keep the ordinary DTO/erased-interface and
  inherited constructor fixture as ordinary JavaScript with no injected metadata.
- In the actual emitted code capture for both bundlers, assert no
  `effex:constructor` or generated constructor factory. Keep the existing
  `effex:service-dependencies`, receiver rewrite/hoist, and no-new-import
  assertions. Use a source without the old symbol literal for this check.
  Add a POST request to the existing compiled uWS greeting fixture (already
  supplies an in-memory server) and assert 200 and the same JSON shape as GET.
- In [semantic.test.ts](../../packages/compiler/test/semantic.test.ts), delete
  the constructor-symbol analysis and its `proof.ts` and `tokens.ts` fixtures
  once unreferenced.
  Expect only classes with actual key access (or a deferred key diagnostic) in the
  result; use `byName.has(name)` to prove classes with no access have no entry.
  Keep the exact token, alias, shadowing, scope, call position, and hoist assertions
  from the service-key fixtures.

While the old compiler still exists, migrate fixtures without deleting unrelated
assertions. Change the semantic entry expectations and add the no-constructor-output,
arity-rejection, and shared method/key slot assertions together with step 3.
Do not leave expected failures in the suite between steps.

## 3. Remove the mechanism from compiler and core together

### Compiler

1. In [tsrs-analyzer.ts](../../packages/compiler/src/compiler/tsrs-analyzer.ts),
   delete constructor inference (`injectionFor`, `dependency`, constructor/import
   diagnostics and unused AST imports). Keep the tsrs project, class walk,
   declare/file filters, and per-file canonical core export resolution. Run
   [service-access.ts](../../packages/compiler/src/compiler/service-access.ts)
   without changing covered syntax or symbol identity. Only create a class entry
   if it returns access, including an access result with a deferred diagnostic.
   Compute inner/outer decorator positions only then. Still descend into nested
   class declarations. Omit files with zero entries from the transform map.
2. Replace internal `Injection` in
   [compiler.ts](../../packages/compiler/src/types/compiler.ts) with a single
   service entry shape: class name for the semantic fixture, positions, and
   `ServiceAccess` fields (`tokens`, `calls`, `hoists`, `error`). Update
   [injection-plugin.ts](../../packages/compiler/src/compiler/injection-plugin.ts)
   and [injection-edits.ts](../../packages/compiler/src/compiler/injection-edits.ts).
   Drop `effex:constructor`, the generated `new Target(...arguments)` closure and
   its value-name collision loop. Keep immutable own service-dependency facts,
   lazy tokens, both decorator positions (preserve facts on replacements), and
   the original receiver edit, hoist, collision, and sourcemap logic. Keep
   `effexCompiler`, `CompilerOptions`, `tsrsTransform`, plugin order, and watch
   invalidation. Do not rename the package or public imports.

### Core and bootstrap

1. Remove `defineInjection` and its file/re-export in
   [extension.ts](../../packages/core/src/extension.ts), `InjectionDefinition` in
   [core.ts](../../packages/core/src/types/core.ts), and the
   `effex:constructor` key in
   [metadata-keys.ts](../../packages/core/src/metadata/metadata-keys.ts).
   Do not read old metadata during plan construction or use it for a fallback.
2. In [create-provider-plan.ts](../../packages/core/src/providers/create-provider-plan.ts),
   validate the **selected** `useClass` candidate, after ownership/handoff has
   selected a factory/value override. If `useClass.length > 0`, throw a `TypeError`
   naming the class: `ClassName is a class provider and must be constructible without arguments`.
   This is a runtime sanity check, not TypeScript arity inference: default, rest,
   or implicit inherited signatures can hide parameters from `.length`. The
   contract is always zero arguments, even for those signatures. Do not parse
   function source or globally narrow `Class`, `ServiceClass`, or `HandlerClass`;
   factory-backed registrations still use classes that take arguments as
   token/decorator identities.
3. For class plans collect method bindings and service facts from classes/bases.
   Use the effective `MetadataReader` for the plan, including any overlay used
   by staged registrations. If `createProviderPlan` now takes a reader, do not
   substitute `graph.metadata`; otherwise keep the existing graph reader.
   Keep first-seen method token order followed by key-only tokens. Give each
   distinct token a plan-local index where method/key slots must be merged.
   Keep the simple no-binding and already-deduplicated key-only paths. Store the
   slot for **each** method binding and each distinct key binding. A
   shared token is one dependency but must populate both binding stores; don't
   omit its key binding because a method declared it. Keep method binding order
   and inheritance/override behavior. Reuse this ordered plan at startup and
   dynamic registration. Do not add work to the shared event dispatch path.
4. For class plans with bindings keep the internal `ProviderPlan.construct`
   callback to create the instance with **zero** args, enforce the existing
   object-instance guard, and bind the resolved values by their planned slots.
   Delete constructor-argument slicing and custom construction. For plain
   class plans the [provider layer](../../packages/core/src/services/effect-provider-layer.ts)
   must construct with zero args, not pass the plan's dependency tuple. Leave
   `provider.inject` for factory/effect plans, `dispose`, Effect acquisition,
   scoped finalization, and the layer context unchanged.
5. In [effect-runtime-resources.ts](../../packages/core/src/services/effect-runtime-resources.ts)
   change only the named-init requester label from `Class.onStartupInit constructor`
   to `Class.onStartupInit`. Keep the early-demand plan, timing, same-scope lookups,
   no-module config dependency rule, and failure/rollback paths. Update the
   expected diagnostics in staged-runtime, class-service, and runtime tests.
   If the staged DI `stage()` contract is in the base, update its description
   to match the retained method and service facts without changing transactions.
   Nothing in the event bus, module graph, declaration queue, or container
   registry should need redesign.

Run:

```sh
pnpm exec vitest run packages/compiler/test packages/core/test packages/app/test packages/events/test packages/http/test
pnpm typecheck
```

The target gate includes static, staged, and dynamic provider validation;
required-arg class rejection before acquisition; preserved factory
construction/ownership; visible, invisible, missing, and cyclic service facts;
class key and method binding overlap; pre-init ordering and resource cleanup;
and real compiled facts on both supported bundlers.

## 4. Documentation, build, and sign-off

1. Update [README](../../README.md), [architecture](../ARCHITECTURE.md),
   [package guide](../PACKAGES.md), [app README](../../packages/app/README.md),
   [HTTP README](../../packages/http/README.md),
   [health README](../../packages/health/README.md),
   [uWS package](../../packages/http-uws/README.md) and
   [example](../../apps/example-uws/README.md) READMEs. Update repository,
   compiler, and core instructions whose examples/rules still require
   constructor inference. Convert the root README's service and container examples,
   the app README's command examples, and the HTTP README's upload handler to key
   reads. Keep the upload storage factory. Describe the zero-argument class
   contract, instance key binding, and explicit factories in current terms.
   Rename the generic metadata test's "constructor facts" description to "class
   facts"; keep its own-property/snapshot assertions. Update the
   [benchmark fixture comments](../../apps/benchmark/suite/di-effex.ts),
   [summary text](../../apps/benchmark/suite/summary.ts), and matching
   [REPORT.md](../../apps/benchmark/REPORT.md) descriptions without claiming new
   numbers or changing other frameworks' setup.
2. In planned, not-yet-executed work, align current instructions with the new API
   if necessary. In [Cache](./cache.md), bind the example repository with
   `methodDependency(UserService.prototype.findById, UserRepository)` after the
   decorated class declaration. Use the bound reader inside `findById`; keep
   its Promise signature and class registration, and describe explicit
   symbol-token injection without assuming inference.
3. Check source and prose with the searches in step 0, including untracked
   migration files if any. Read every constructor/inference match in current
   Effex docs, including working examples and benchmarks; leave only accurate
   descriptions of ordinary construction, explicit factory wiring, or
   unrelated mechanisms. Negative assertions, historical data, and third-party
   DI are not removed. No production class binding with required arguments
   may remain. Keep ordinary constructors, including payloads.
4. In the implementation checkout, run the package build **before** `pnpm check`:
   its test step precedes its build step, and generated-project tests consume
   built workspace exports.
   Keep the existing Bun smoke skip if Bun is absent. Run the benchmark
   verification workload without rewriting the report. Run the following in
   Bash and stop the block on an unexpected command failure:

   ```bash
   set -e
   set -o pipefail
   pnpm build
   pnpm check
   pnpm docs:check
   pnpm --filter @effex/example-cli build
   GREETING_PREFIX=Hello GREETING_SUFFIX='!' pnpm --filter @effex/example-cli run start Ada | grep -F 'Hello, Ada!'
   pnpm --filter @effex/create build
   pnpm --filter @effex/create exec node dist/index.js --help | grep -F 'type:generate'
   pnpm --filter @effex/benchmark test
   git diff --check
   ```

5. Exercise two compiled CLI command bodies offline. Help alone doesn't invoke
   them. Use a fresh scratch directory outside both checkouts; do not request
   installation for the generated project. The negative schema case must reach
   the file read and fail with `ENOENT`, not a missing key or provider.

   ```bash
   set -e
   repo=$(pwd -P)
   smoke=$(mktemp -d "${TMPDIR:-/tmp}/effex-ctor-di-smoke.XXXXXXXX")
   printf 'Smoke directory: %s\n' "$smoke"
   (
     cd "$smoke"
     node "$repo/apps/effex/dist/index.js" create --name=demo --runtime=node --package-manager=pnpm
     test -s demo/package.json
     if node "$repo/apps/effex/dist/index.js" type:generate --type=protobuf --schema="$smoke/missing.proto" > schema.log 2>&1; then
       printf '%s\n' 'Expected a missing schema error' >&2
       exit 1
     fi
     grep -F 'ENOENT' schema.log
   )
   ```

   Remove only this resolved smoke directory after recording the results.

6. Verify the removal in **ignored build outputs** as well as sources.
   Confirm `packages/core/dist/extension.d.ts` and
   `packages/compiler/dist/index.js` exist. The command below must return exit
   1 (no matches); a search error or absent output is not a pass.

   ```sh
   rg --no-ignore -n -g '*.{js,mjs,cjs,ts,mts,cts}' \
     'defineInjection|effex:constructor|InjectionDefinition|__effexDependencies' \
     packages/*/dist apps/example-cli/dist apps/effex/dist apps/benchmark/dist
   ```

7. Use `cmp` on the two copies of `packages/events/test/event-bus.bench.test.ts`
   to confirm that the harness is still identical after formatting/linting.
   Run `pnpm --filter @effex/events bench:bus` in alternating reference and
   candidate checkouts for five pairs, on the same machine and Node version
   without other builds running. Report each metric's median and range
   across runs and its operation count. The 10%
   regression budget covers registered plain, registered key, and synthetic
   startup + shutdown. For an above-budget median, repeat the five pairs once
   on a quiet machine. A persistent above-budget median with separated ranges
   is a confirmed regression: inspect planning/binding changes, not unrelated
   dispatch code. If ranges overlap, report the result as inconclusive rather
   than a regression or a no-regression claim. Check the selector controls for
   environmental drift. Do not present synthetic numbers as application
   throughput or claim a constructor-to-key speedup.

Done means the source and build agree, functional gates pass, and there is no
confirmed performance regression. Report inconclusive or unrun gates separately
from passes. Confirm `git status --short` in the implementation checkout contains
only migration changes; report its path, pinned base, exact commands and results,
and any baseline failures or Tasks follow-up. Leave the original checkout alone.

### Upgrade and rollback

Migrate consumers while old compiler and runtime still support both styles.
Then update the compiler, core, first-party libraries, and dependent apps as one
release unit; rebuild consumers from source so old generated constructor facts are
not relied on. Do not publish or commit unless requested. Roll back by redeploying
the previous matched build or reversing only this migration's patch/approved
commit, including docs and fixture changes. Do not combine old compiled apps
with the new runtime and expect constructor DI. There is no stored data or
configuration format migration.
