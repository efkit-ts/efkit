# Typed tasks and trigger adapters

## Goal and scope

**Deferred:** Do not start implementation, install dependencies, or run the
implementation sequence until [Database (Task 13)](../ROADMAP.md#task-13-database) is
implemented and its stated TypeORM, Drizzle, scope, and failure verification
has passed. If it is incomplete or unverified, stop and report the blocker.

Implement a task capability that registers ordinary Effex handler classes and
executes them asynchronously through one selected adapter. Explicit tasks and
recurring schedules are separate handlers, but both use the same middleware,
lifecycle, module ownership, and scoped execution mechanisms.

Deliver an in-process adapter, a BullMQ/Redis adapter, and an Agenda adapter.
Implement them in that order so the first proves the contract without external
storage. Agenda accepts a host-supplied backend and is verified with MongoDB;
other Agenda backends are not certified by this plan. Adapters do not acquire
or require an Effex database provider unless the eventual database design
explicitly calls for it.

This is an implementation plan, not an instruction to start implementing it
now. Examples below describe the intended new API; these task APIs do not
currently exist.

### Design decisions

- Name the concepts `Task`, `@OnTask(name)`, `@OnSchedule(...)`, and `@UseTasks(...)`.
- An adapter decides how a trigger is submitted and executed. Do not expose
  separate direct and queued submission methods.
- `trigger(name, payload)` is type-safe and asynchronous. Its promise resolves
  when the task was successfully created/accepted, **not** when processing
  completes. It rejects if submission fails.
- All three adapters support manual and scheduled triggers. The in-process
  adapter is volatile and single-process; BullMQ and Agenda use their
  respective persistent backends and may redeliver.
- Payloads must be JSON-compatible for all adapters. The same task should not
  accept a payload locally that silently changes when sent to Redis.
- `@OnSchedule` does not accept a payload. A class must use either `@OnTask`
  or `@OnSchedule`, not both. A scheduled handler can call a shared service
  also used by a task handler.
- `@OnSchedule(cron, { startFrom: Date })` can delay the start of a schedule.
  `startFrom` is an absolute instant, not a payload.
- Follow existing handlers: use `@OnTask("name")` and schema's `@Payload`
  instead of a static class property or a custom payload declaration.
- Use an explicit typed name-to-schema registry to type `trigger`. TypeScript
  cannot recover decorator arguments from a decorated class's type.
- A `TaskService` also supports `createTask(name, Handler)` and
  `scheduleTask(cron, Handler, options?)` while the application is running.
  `createTask` registers a handler; it does not enqueue a task. Registered
  names are invoked with the same adapter `trigger` method.
- Support both predeclared task names and arbitrary runtime names. For an
  arbitrary name, `createTask` returns a typed handle accepted by
  `taskAdapter.trigger(handle, payload)`. A string created at runtime cannot
  extend a previously compiled TypeScript string-to-schema map.
- For BullMQ and Agenda, the application must register the same runtime handlers and
  schemas on **all workers** before triggering them. Runtime registration is
  local to each process; the adapter cannot distribute JavaScript classes.
- Propose `Promise<void>` for the application-facing `trigger`, matching the
  requested ordinary async API. Internally use the existing Effect runtime and
  scopes. `await trigger(...)` means accepted, not completed.

### Non-goals

No workflow engine, workflow replay, task-result polling, progress API,
HTTP server, mandatory Effect code in user handlers, global queue, default
process-exit policy, locks, or exactly-once execution. Do not make BullMQ or
Agenda types part of the task contract.

### Review decisions

The design below incorporates both independent reviews. It specifies worker
failure reporting and CLI behavior, a two-phase registration transaction,
stable persistent schedule IDs, sound payload typing, explicit activation,
bounded in-process queuing, and the earlier shutdown and boundary fixes.
Implementation must prove them with the tests below. No background job or
event registry is added to core or app.

## Repository facts to respect

Run commands from the repository root. Read [AGENTS.md](../../AGENTS.md),
[package guidance](../../packages/AGENTS.md), [core](../../packages/core/AGENTS.md),
[events](../../packages/events/AGENTS.md), [utils](../../packages/utils/AGENTS.md),
and all of `node_modules/effect/AGENTS.md` before implementation. Use the
pinned Effect 4.2.0 and follow its guide links for scopes, fibers, clocks, and
schedules. Use public package exports across boundaries, one value export
per implementation file, standard decorators, and existing DI.

Existing implementation patterns:

- `packages/messaging/src/decorators/use-messaging.ts` composes
  `UseLayer`, `UseModule`, `EventModule`, and adapter definitions.
- `packages/messaging/src/messaging.module.ts` resolves an adapter in its
  registration owner's scope, validates ownership, starts supervised work via
  `BackgroundWork`, and gates delivery on `ApplicationReadiness`.
- `packages/events/src/event.module.ts` provides handler ownership,
  `EventModule.configure`, and stop/drain. Its `OnStage` methods use lifecycle
  object identity, and after stages are not finalizers.
- `packages/events/src/services/event-bus.ts` has
  `prepareMessageDispatch` / `dispatchMessageContextEffect` for dispatching
  only a registration's handlers in the current Effect runtime and scope.
- `packages/messaging-kafka/src/services/kafka.ts` illustrates an adapter
  definition with a token and provider; its adapter handles an external
  Promise callback at a host boundary and closes owned resources.
- `packages/core/src/runtime/invoke.ts` normalizes sync, Promise, Effect, and
  generator handlers. Reuse EventModule rather than rebuilding that behavior.
- Compiled class providers can use `yield* serviceKey(Token)`. The compiler
  emits immutable dependency facts and passes the receiver; the existing
  `createProviderPlan` reads facts from the implementation and its bases and
  binds owner-visible values at construction. This includes dynamic class
  providers; factory/value instances are not bound. Reuse that provider path
  for declared and runtime task handlers. Never add per-callback context
  projection or resolve owner services in the worker's dispatch path. See the
  [class-service documentation](../../README.md#class-services-with-servicekey).
- `ModuleContext.useLayer` is init-only. EventModule currently compiles its
  handler ownership and middleware at bootstrap; EventBus's
  `prepareEvent` accepts an already prepared route but does not discover
  runtime handler metadata or construct middleware. The application metadata
  reader is a startup revision snapshot. Runtime registration therefore
  requires a shared, owner-aware dynamic registration seam; calling `On` on a
  class after bootstrap alone does not register it.
- `packages/schema/src/events/messaging/payload.ts` composes `BasePayload` and
  `UseMiddleware`; its middleware decodes a schema in the validate stage and
  writes `context.payload`. The HTTP and gRPC schema subpaths follow the same
  pattern. `packages/events/src/decorators/on.ts` rejects a second `@On`
  declaration on the same handler.
- Selected client, gRPC and HTTP errors now use `Schema.TaggedError`. Follow
  the existing typed-error conventions for task failures and preserve original
  causes and explicit failure reporting.
- The `apps/effex` module/feature scaffolder and installer now return Effects;
  optional installs run as scoped child processes. Extend those paths without
  starting a runtime inside handlers, and preserve
  [cancellation and failure reporting](../../apps/effex/README.md#scoped-command-cancellation).
- Example hosts read Effect `Config` through `ConfigProvider` at bootstrap and
  pass decoded options into root/module factories. Keep decoded secrets
  redacted until their owning adapter needs them; follow the
  [bootstrap configuration pattern](../../README.md#bootstrap-configuration)
  when task scaffolds expose settings.
- [tsconfig.json](../../tsconfig.json) separately lists intentionally used
  unstable and experimental Effect exports. Add exact `module#export`
  allowlist entries for newly used unstable or experimental APIs, including
  test-only usage.
- [every.ts](../../packages/utils/src/lib/every.ts) and its
  [tests](../../packages/utils/test/every.test.ts) are tracked, have no
  production callers, and `every` is not exported by `@effex/utils`.
  Today it returns strings. **Step 2 changes both `every(interval, unit)`
  and `every(unit).at(value)` to return a native `Cron.Cron`, not a string.**
  Numeric week intervals must fail: `every(2, "week")` is invalid, while
  `every("week").at("monday")` remains
  valid. Move the builder and tests to `@effex/tasks` when implementing
  step 2 so `@effex/utils` stays free of Effect.
- The [adoption tracker](../effect-adoption.md) assigns `Cron` to this plan.
  Effect 4.2.0 has `Cron.parse`, `Cron.next`, `Cron.format`, and
  `Schedule.cron(Cron)`. BullMQ and Agenda require text and use their own
  cron parser. See [the adapter boundary](#cron-inputs-and-the-adapter-boundary).

## Public usage and types

Implement the following shape, adjusting internal type names only if necessary
to satisfy the compiler. `TaskContext<S>` extends the existing event context;
`context.payload` is the schema-decoded value of `S`, while raw input is
untrusted. `every` comes from `@effex/tasks` and returns an Effect `Cron`;
the scheduling APIs also accept an explicit five- or six-field cron string.

```ts
const Notification = Schema.Struct({ userId: Schema.String });
const taskSchemas = { "send-notification": Notification } as const;

@OnTask("send-notification")
@Payload(Notification) // from @effex/schema/tasks
class SendNotification {
  constructor(private readonly notifications: NotificationService) {}

  async handle(context: TaskContext<typeof Notification>) {
    await this.notifications.send(context.payload.userId);
  }
}

@OnSchedule(every("day").at("8:00"), {
  id: "daily-report",
  startFrom: new Date("2027-01-01T00:00:00Z"),
})
class DailyReport {
  async handle() {
    // Generate the report.
  }
}

const handlers = [SendNotification, DailyReport] as const;
const tasks = inProcessTasks<typeof taskSchemas>();
const TaskServiceToken = createToken<TaskService<typeof taskSchemas>>("tasks");

@Module()
@UseTasks({
  adapter: tasks,
  token: TaskServiceToken,
  handlers,
  schemas: taskSchemas,
  processing: "manual",
})
class Root {}

// At an application/API boundary, after bootstrap:
await app.get(TaskServiceToken).startProcessing();
const taskAdapter = app.get(tasks.token);
await taskAdapter.trigger("send-notification", { userId: "123" });

// Both must be compile errors:
await taskAdapter.trigger("send-notification", { wrong: 123 });
await taskAdapter.trigger("unknown", {});
```

Programmatic registration is an alternative to handler-routing decorators:

```ts
@Payload(Notification)
class RuntimeNotification {
  async handle(context: TaskContext<typeof Notification>) {
    // Use context.payload.userId.
  }
}

class RuntimeReport {
  async handle() {
    // Generate the report.
  }
}

const service = app.get(TaskServiceToken);

// This name is in taskSchemas, but no handler needs to be registered at boot.
await service.createTask("send-notification", RuntimeNotification);

// A new runtime name returns a typed handle; it does not widen string names.
const dynamic = await service.createTask("runtime-notification", RuntimeNotification);

await service.scheduleTask(every("day").at("8:00"), RuntimeReport, {
  id: "runtime-report",
  startFrom: new Date("2027-01-01T00:00:00Z"),
});

// Each worker calls this after its local runtime registrations are complete.
await service.startProcessing();

await taskAdapter.trigger("send-notification", { userId: "123" });
await taskAdapter.trigger(dynamic, { userId: "123" });
```

These are alternative configurations: do not register `SendNotification` at
bootstrap and then register `RuntimeNotification` under the same name. The
second registration must fail explicitly.

`processing` defaults to `"auto"` for declared handlers. Use `"manual"` for
persistent workers that must restore programmatic registrations after startup.
In manual mode the adapter may connect and register schedules, but must not
claim or dispatch jobs until `startProcessing()` succeeds. It rejects manual
`trigger` calls before activation; registrations remain available. Activation
is idempotent and fails explicitly after shutdown or if worker startup fails.
In both modes, `trigger` rejects before activation; `"auto"` mode activates
asynchronously after application readiness. `startProcessing()` called
before application readiness, including from a startup hook, rejects promptly
without awaiting readiness. It may be retried after readiness. Extend
`ApplicationReadiness` with an `isReady()` synchronous predicate backed by
the host's actual running state and settled successful readiness Deferred;
update the host binding and directly dependent fixtures. Do not infer this
from an asynchronously updated observer flag, which can race `bootstrap()`.
Every instance must be configured and activated independently. A caller may
still register more handlers after activation, but must coordinate the new
registration on all relevant workers before submissions or schedule fires.
The gate must prevent **fetching and locking**, not merely wait inside a
processor after a job is claimed. Construct a BullMQ worker with
`autorun: false` and start its run loop only at activation; define Agenda jobs
but do not call `agenda.start()` before activation. In-process scheduling and
worker dispatch likewise wait for activation. In `"auto"` mode activate after
the application readiness signal, preserving ordinary declarative startup.
In CLI mode no task worker or scheduler starts; `startProcessing()` and
`trigger()` reject explicitly instead of accepting work that this registration
cannot process. Do not fork a task-owned worker before determining whether
`BackgroundWork.start` skipped its acquisition.

`bullMqTasks<typeof taskSchemas>({ connection, queue })` and
`agendaTasks<typeof taskSchemas>({ backend, namespace })` return the same
`AdapterDefinition` shape and can replace `inProcessTasks<typeof taskSchemas>()`
without changing declarations or `trigger` calls. `connection` or `backend`
can be a supported instance or a visible DI token, following existing adapter
ownership conventions. Do not require `@UseClient`: the same selected adapter
token exposes `trigger`; there is only one submission API.

### Type-level requirements

1. Define the manual task map from an `as const` name-to-schema registry.
   The `trigger` input type is each schema's **encoded** type; handler
   `context.payload` is its decoded type. Do not conflate encoded and decoded
   types when schemas transform data. `@Payload` attaches validation as for
   existing handlers, not a bespoke payload decorator in `@effex/tasks`.
2. Derive a **union of correlated argument tuples** from that map:
   `[name: K, input: Schema.Codec.Encoded<Map[K]>]` for each `K`. This prevents a
   union-valued name from being paired with a payload valid only for a
   different task. Require the second argument. Payload-less manual tasks use
   an explicit schema accepting their chosen JSON value, such as `{}`.
3. Keep the schema registry in the adapter's public type, including through
   its `AdapterDefinition.token` and `UseTasks`. Do not widen it to `string`
   or `unknown`. A widened registry must not expose a success-shaped
   `trigger(string, unknown)`.
4. For a registered, predeclared name, the registry and `@Payload` must
   reference the same schema object. Reject duplicate handlers, missing
   schemas for decorated tasks, and mismatches at bootstrap or programmatic
   registration. A registry entry may remain unbound until a later
   `createTask` call; triggering it before registration rejects. Check that
   `UseTasks`, the service token, and the adapter token use the same registry
   type. Do not claim decorator metadata is visible to TypeScript.
5. For arbitrary names, infer the schema from the handler method's
   `TaskContext<typeof Model>` type and return `TaskHandle<typeof Model>`.
   Include a type-only schema marker in the context so encoded information
   survives inference even when encoded and decoded types differ. Make
   `@Payload(Model)` statically constrain the handler with a function-typed
   property, `handle: (context: TaskContext<typeof Model>) => unknown`, not
   method syntax: TypeScript method-parameter bivariance permits incompatible
   contexts. Check both wider and narrower incompatible schemas, including
   different encoded types with identical decoded types. Preserve support for
   handler constructors with DI parameters. Verify model metadata at runtime.
   Overload the single `trigger` method for typed handles; do not add a separate
   trigger API.
   A standalone strict `effect-tsgo` prototype demonstrated this inference,
   including rejection of a mismatched model. Verify the actual declarations
   with tsrs. Reject ambiguous untyped handlers rather than infer `any`.
6. Prevent a known-name type mismatch from falling through the arbitrary-name
   overload. Add compile-time cases for valid and invalid names, payload
   fields, missing payloads, correlated union names, encoded versus decoded
   schemas, dynamic handles, known-name mismatch, and both token types.
   Verify that `@OnSchedule` has no payload argument.
7. Constrain registry schema **encoded** types and dynamic-handle encoded
   types to JSON-compatible values at compile time. Reject `any`, `unknown`,
   `undefined` as a value, `bigint`, functions, symbols, and non-JSON object
   types; allow nullable values, arrays, nested objects, and missing optional
   properties. With `exactOptionalPropertyTypes`, absent optional fields are
   valid, but explicitly present `undefined` is not. Use a recursive structural
   check, not `Record<string, JsonValue>` as a blanket constraint on interfaces.
   Include `@ts-expect-error` cases for `Schema.Unknown` and bigint; validate
   both type inference and emitted tsrs declarations. Finite `number` cannot
   be proved statically and remains a runtime check.
8. JSON compatibility is a runtime contract too. Reject non-finite numbers,
   `undefined`, bigint, functions, symbols, cyclic structures, sparse arrays,
   and non-plain objects rather than silently converting or dropping values.
   Reject non-JSON input before acceptance. Snapshot accepted data so later
   caller mutation does not alter a queued execution. Domain schema decoding
   happens after acceptance during execution, not during `trigger`.

Type safety protects calls compiled against the same declarations, not
untrusted Redis data or a mismatched producer version. Validate the received
envelope and JSON shape before dispatch. Decode the input with the declared
`@Payload` schema in the validate stage, including for queue deliveries.
Schema failures fail execution and prevent the handler and acknowledgement.
For runtime registrations, the type-only schema marker conveys type
information; actual validation still uses the schema recorded by `@Payload`.
Do not treat a handle or generic annotation as runtime proof.

## Contract and execution design

### Task registration

Create `packages/tasks` as `@effex/tasks`. Add public types for task handlers,
the schema registry, typed trigger, task/schedule contexts, schedule
declaration, adapter, and options. Use explicit export barrels.

- `@OnTask(name)` validates a stable name and delegates to `On` under the
  `task:` namespace, like `@OnMessage`. Task names, schedule IDs, and
  persistent adapter namespaces use the exact grammar
  `[A-Za-z0-9][A-Za-z0-9_.-]*`; reject empty names, colons, braces, wildcards,
  whitespace, and non-strings. Manual tasks require `@Payload` and an entry
  in the registry, even for an empty JSON input.
- `@OnSchedule(cron, options?)` declares a separate handler event and its
  schedule. The cron argument is `string | Cron.Cron`; there is **no
  application payload or payload option**. Give each schedule a
  route identity distinct from its cron expression; multiple handlers may use
  the same cron expression. The in-process adapter may default `id` to the
  class name. BullMQ and Agenda require an explicit `id` for every scheduled
  handler, rejecting missing IDs before creating persistent jobs; this avoids
  duplicate schedules after renaming or minification. Use the ID, not the
  cron expression, for its event route and persistent scheduler. Validate
  IDs, cron input, optional timezone, and duplicates during bootstrap.
  Support optional `startFrom: Date`: reject an
  invalid date and snapshot its timestamp when the decorator is evaluated so
  later mutation of the supplied `Date` cannot alter the declaration.
  `startFrom` is an absolute instant; the timezone determines cron matching,
  not interpretation of the `Date`. The first eligible occurrence is the first
  cron instant strictly after `T` and at or after `startFrom`, when supplied.
  For BullMQ/Agenda, `T` is captured immediately before the first backend
  registration call, even if workers are manually paused; persistent backend
  missed-run behavior remains backend-specific. For in-process schedules
  registered before activation, capture `T` at activation; for schedules added
  to an active worker, capture `T` immediately before registration commits.
  On later activation/restart recompute in-process `T` and skip missed
  occurrences. Document timezone/DST, `startFrom`, and ID stability.
- Each declaratively registered handler carries exactly one `@OnTask` or
  `@OnSchedule`; programmatic handlers may omit both. Reject both, repeated
  declarations, and `@Payload` on scheduled handlers. Match the existing `On`
  duplicate-declaration behavior. Scheduled invocations have no application
  payload; any adapter-internal marker is not exposed as one.
- `@UseTasks({ adapter, token, handlers, schemas, middleware?, errorHandlers? })`
  accepts one adapter definition or a visible token and a typed `TaskService`
  token. When given a definition, register its provider once, then compose
  `TaskModule` and shared `EventModule` as in `UseMessaging`. Register only
  these handlers and use one explicit
  `TaskLifecycle` constant: `validate -> handle -> result`. Support the
  existing middleware options and `@OnStage(TaskLifecycle, ...)` without
  adding a new stage-registration API.
- Validate the handler list, exactly one handler declaration, task names,
  registry/schema consistency, schedule IDs, adapter contract, ownership,
  and visible dependencies before accepting work. Preserve EventModule's
  existing rule that a handler belongs to one module. A duplicate adapter
  registration must fail rather than start two consumers.

### Cron inputs and the adapter boundary

- Export `every` and its `TimeUnit` type from `@effex/tasks`. Both
  `every(interval, unit)` and `every(unit).at(value)` produce `Cron.Cron`,
  not `Schedule` and not a string. Preserve the current interval/weekday
  grammar; compile its expressions with `Cron.parseUnsafe`, which throws
  on invalid cron. Validate positive safe-integer intervals; the `.at`
  overload accepts only `"hours" | "day" | "week"`. Numeric weeks and
  subsecond intervals are not expressible. Calendar day steps reset at
  month boundaries. The builder leaves the timezone unset; the task
  registration sets it, or a direct `Schedule.cron(every(...))` call uses
  Effect's host-zone behavior.
- Both `@OnSchedule` and `scheduleTask` use one normalization path before
  schedule preparation. Parse strings with `Cron.parse`, recognize native
  values with `Cron.isCron`, and reject any other input. Preserve typed
  parse failures. Resolve a named timezone with `DateTime.zoneMakeNamed`;
  use the native Cron's zone if present, else `options.timezone`, else
  `UTC`. If both specify a zone, require the same canonical named zone.
  Reject offset-only zones and invalid zone names. Normalize a native Cron
  with `Cron.make` from its fields, retaining `and` and `onDstOverlap` so an
  unzoned value gets the chosen zone without a format/reparse.
- Store the normalized `Cron` in the plan. The in-process adapter consumes
  it directly with `Cron.next` and `Schedule.cron`. At the BullMQ/Agenda
  boundary only, send `Cron.format(cron, { includeSeconds: true })` with the
  normalized named timezone as a separate backend option. `Cron.format`
  loses `and`, `onDstOverlap`, and the zone. For the portable persistent
  subset, reject both day-of-month and weekday being restricted together,
  and reject any nondefault `onDstOverlap` policy, before backend calls.
  The local adapter keeps those native semantics. The backends still
  choose their own behavior across DST gaps and overlaps; use the live
  tests to document it, not to promise identical schedules.
- Effects and tests use an explicit clock for the anchor instant. Normalize
  once per registration and use the same normalized Cron for the eligibility
  calculation and adapter schedule. Do not recover from invalid schedules
  by changing the timezone, falling back to an expression, or guessing.

### Programmatic registration while running

The service methods are Promise-facing registration boundaries and do not
perform task execution themselves:

- `createTask(name, Handler)` registers a named manual handler. It checks its
  `@Payload` model, creates the runtime route, and returns a typed handle
  after registration commits. For a predeclared name, validate against that
  registry entry. For an arbitrary name, use the handler's declared model and
  return a handle; only the handle overload can statically type an arbitrary
  name. A `@Payload` schema and matching `TaskContext<typeof Model>` are
  required, just as for declared tasks.
- `scheduleTask(cron, Handler, options?)` registers a no-payload schedule.
  Support the same `id`, `timezone`, and `startFrom` options and validation
  as `@OnSchedule`: an explicit ID is mandatory for persistent adapters and
  only the local adapter may default to `Handler.name`. Resolve only after the
  adapter has accepted the schedule. The handler must not carry `@Payload`.
- A programmatic handler need not carry `@OnTask` or `@OnSchedule`. If it does,
  require the declaration to agree with the programmatic operation, and
  reject a class or name already registered, conflicting declarations,
  handler ownership conflicts, and calls during shutdown. Do not mutate
  decorator metadata to register the handler.
- Bind the service to its declaring module and adapter registration. Resolve
  handler and middleware dependencies through that owner's DI visibility and
  application resource scope, not the root container or `new Handler()`.
  Dynamic providers and finalizers must participate in rollback and shutdown.
- Add an owner-scoped runtime registration operation to `@effex/events`, owned
  by EventModule/EventBus, not a task-private handler registry. Export the
  minimal capability-facing registrar from a new explicit
  `@effex/events/extension` subpath rather than adding a general root API.
  Bind each registrar to its declaring owner; callers cannot impersonate a
  different module. Extract a per-handler route planner from
  `packages/events/src/events/route-descriptors.ts` and share it with
  bootstrap: reuse global, module and handler middleware extraction,
  ordering, replacement, parameters, lifecycle validation and bound method
  construction. `EventBus.prepareEvent` alone only compiles a closure and does
  not build or publish route indexes, so it is not the registration API.
- Implement publication in EventBus under a serialized registration gate.
  Build one immutable revision containing definitions, routes, matchers,
  key lookup, owner lookup, global selector, child-route memoization and
  `handlerCount`, then replace the live revision in one synchronous operation.
  Preserve the existing owner-specific error-handler groups: dynamic handlers
  use the declaring owner's already committed error routes, not a new error
  registry. Replace cached group selectors with revision-aware entries and make
  previously returned `prepareMessageDispatch` closures refresh on revision
  change. Do not mutate frozen handler arrays or expose partially updated
  indexes. Dispatches already admitted keep their original prepared route.
  Validate static and dynamic duplicates and class ownership against the same
  EventBus state. Preserve existing handler-local middleware replacement
  validation; do not silently ignore or newly reject supported replacements.
- Keep provider registration and event registration separate: DI registration
  still does not reconfigure events, as required by core policy. Update
  `packages/events/AGENTS.md` to document this explicit EventModule-owned
  runtime registration path alongside bootstrap options. Do not add a
  capability-owned lifecycle store or global cross-application event table.
- The bootstrap metadata reader is a revision snapshot. For a handler class
  introduced after startup, take a registration-time declaration snapshot for
  that new handler and its attached middleware, while retaining the existing
  application's committed module/global policy. Do not replace the
  application's snapshot or change already committed routes.
- Use the registering module's injected, owner-scoped DI container. Extend the
  existing dynamic provider planner with an internal staged acquisition and
  commit/rollback operation; keep the public `DIContainer.register` behavior
  unchanged. The staged path must pass the registration-time declaration
  reader (including compiled `serviceKey` facts on the implementation and
  bases) into the same class-provider planner. Preserve pre-publication
  visibility and cycle checks and bind once at construction. Do not use
  init-only `ModuleContext.useLayer` after startup or fall back to root
  permissions or per-invocation provisioning.
- Use one explicit two-phase local transaction for `createTask` and
  `scheduleTask`:
  1. Under the registration gate reserve the name and owner, validate
     dependencies/visibility and route metadata, acquire the handler and any
     new middleware into a child scope, and build the complete DI and EventBus
     revisions without publishing either. A schedule route may be visible only
     as a **staged**, non-dispatchable entry with a Deferred readiness gate;
     ordinary lookup and `trigger` must not see it as registered.
  2. Persist the schedule if applicable. Workers that encounter the staged
     schedule wait on its readiness gate; the gate rejects if preparation or
     persistence fails, so they cannot acknowledge unhandled work. Before
     commit recheck shutdown and conflicts. Publish the DI binding snapshot
     and EventBus revision together in one synchronous, non-yielding critical
     section; precompute fallible work before the swap. Open the gate and
     resolve registration only after the swap succeeds.
  3. On any failure before publication fail the readiness gate, close the
     child scope, remove staged entries/reservations, and leave the prior DI
     and event revisions unchanged. A retry of the same name and handler must
     succeed. Shutdown rejects new reservations, waits for in-flight
     transactions and prevents any further commit.
- Remote persistence can time out after the backend committed. In that case
  report the error and stable schedule ID, roll back only local staged
  resources, and allow idempotent retry/reconciliation of that exact ID.
  Never promise cross-store rollback or delete another worker's scheduler.
- The application must call `createTask` or `scheduleTask` for equivalent
  runtime handlers on every persistent-adapter worker before a corresponding
  job can be picked up. A process restart requires re-registration. Shared
  storage cannot guarantee that a job is taken by the registering process.
  Follow each backend's actual unknown-job behavior, report failures, and
  never silently acknowledge an unhandled job or claim that all workers are
  ready.
- `scheduleTask` upserts the schedule when each call succeeds; it does not wait
  for other processes. Before starting or restarting persistent workers with
  runtime registrations, use `processing: "manual"`, register the local
  handlers, coordinate readiness across the worker fleet externally, and call
  `startProcessing()` on each worker. For a schedule introduced while other
  workers are active, coordinate those workers before its first occurrence;
  a future `startFrom` can provide time but is not a distributed barrier.
  An unready worker that has already started can still receive an unknown
  job: preserve the job's failure and document operational retry/recovery.

### Schema payload integration

Add a task-specific `Payload` export at the new `@effex/schema/tasks` subpath,
following the existing messaging and gRPC schema integrations:

- The task capability exports one typed token, `taskMetadata.payload`, for
  the model identity and owns
  `TaskPayloadMiddleware`; the middleware hooks `TaskLifecycle`'s `validate`
  stage, decodes `context.input` with `Schema.decodeUnknownEffect`, and sets
  `context.payload`. The application handler sees the decoded type.
- The schema subpath composes `BasePayload(model)`,
  `SetMetadata(taskMetadata.payload, model)`, and
  `UseMiddleware(TaskPayloadMiddleware, { model })`. This preserves
  schema's existing declaration and duplicate checks while allowing TaskModule
  to detect task `@Payload`, reject it on schedules, and compare the model
  with the registry without importing `@effex/schema`. For runtime classes
  read that same token from the registration-time declaration snapshot.
  Do not create a runtime package dependency cycle:
  `@effex/schema/tasks` depends on `@effex/tasks`, not the reverse.
- Add the new schema subpath to the package exports, build entries, aliases,
  and optional peer dependencies, following the other protocol subpaths.
  Test decorator order, duplicate declarations, decoding and failures.

### Adapter responsibilities

The public adapter includes typed `trigger`; the capability-facing side also
starts delivery using an Effect-scoped operation, analogous to
`MessagingAdapter.consume`. Supply it:

1. the immutable registered task/schedule plan;
2. a dispatch function returning an Effect that settles only after handler,
   after stages, and scope finalizers finish; and
3. a way to report adapter failures through existing event error handling.

Keep the exact internal callback types small and private to the capability.
Do not pass mutable per-execution contexts or cache execution results. Give
each task invocation a new event store, context, invocation ID, and scope.
Ensure the task name and input reach only the matching handler in this
registration. Preserve dependency injection, middleware ordering, error
identity, generator normalization, and interruption semantics.

Give each task registration an application-resource-owned, closeable Effect
scope for its worker, scheduler and adapter resources. Register its cleanup
with the application resource scope at acquisition, including startup rollback.
Acquire the worker **inside** the effect supplied to `BackgroundWork.start`,
but fork the actual worker into the task-owned scope and return an observer
effect that awaits it. The acquire callback is not run in CLI mode, so no
worker can escape the existing CLI skip. After `start` returns, if acquisition
was skipped, mark the adapter disabled; its activation and trigger methods
reject. The observer never owns or interrupts the actual worker.

Gate startup and dispatch on `ApplicationReadiness` and, in manual mode, the
activation gate. Start hooks must finish acquiring the observer without
awaiting readiness; wait for readiness in the long-lived worker effect,
otherwise application startup deadlocks. The application host's Promise
`bootstrap()` does not run `executeEffect`, so `BackgroundWork` alone does not
reliably surface post-start worker failures. The observer must explicitly
record the original cause, invoke the owner's event error dispatch once and
emit one generic error log even when no error handler is installed. Mark the
adapter failed and reject future submissions/registrations/activation with that
cause; retain it for shutdown error aggregation. Use the existing
`EventBus.dispatchError` for notification without treating a handled error as
successful processing; if error handling itself fails, retain both causes.
Do not exit the process or pretend the application itself changed state.
Handler failures remain individual failed executions and do not mark a
healthy worker failed.

This distinction is mandatory: `ApplicationRuntime.#cleanup` closes
`BackgroundWork` before any module's `onShutdownStop`; a worker forked inside
that background scope would be interrupted before it could drain. Module stop
closes admission, interrupts scheduler loops, drains accepted local work and
active external workers while EventBus is still open, then closes the task
scope. The task module declares `EventModule` as a dependency so reverse
shutdown ordering stops it before EventModule. The scope finalizer is an
idempotent fallback for startup failure and cleanup failure.

Producer methods are ordinary Promise-facing API boundaries; use
`Effect.runPromise` only at an actual host/API boundary such as BullMQ's
external worker callback, never inside an Effect hook or per-stage execution.
Keep one Effect execution backend.

### Acceptance, failures, and shutdown

- `trigger` validates JSON compatibility and snapshots input, confirms that the adapter is open,
  and resolves only after the in-memory queue accepts it, Redis confirms
  `queue.add`, or Agenda's backend confirms job persistence. Unknown task,
  invalid payload, stopped adapter, and submission failures reject explicitly.
  Do not wait for handler completion.
- Schema decoding happens during the handler lifecycle after acceptance, just
  as for other handlers. A caller bypassing TypeScript may therefore submit
  JSON that is accepted but subsequently fails schema validation; report that
  execution failure and do not claim submission validates domain schemas.
- Handler failures after acceptance cannot reject that already-settled promise.
  Route them through existing module-owned error handling and log an explicit
  failure if needed; do not silently swallow them. Keep payloads and original
  errors out of traces. A failed in-process invocation must not prevent the
  worker from processing the next accepted task.
- Stop new manual submissions and schedules first. In-process shutdown must
  drain accepted tasks while EventBus is still accepting their dispatches;
  BullMQ and Agenda shutdown stop pulling and wait for active handlers,
  leaving pending persistent jobs intact. `EventModule.onShutdownStop` stops
  EventBus before its drain hook, so implement and test the necessary
  task-module stop ordering **before** EventBus stops; do not assume waiting
  until `onShutdownDrain` can start queued tasks. Shutdown may wait for a
  long-running Promise handler; do not claim arbitrary Promise work is cancellable.
  There is no built-in shutdown timeout: an indefinitely blocked handler can
  prevent graceful shutdown until an external host terminates the process.
- Release owned timers, fibers, queues, workers, and connections on startup
  failure and shutdown. Never close an externally supplied Redis client.
  Report resource failures; do not return success-shaped fallbacks. The
  application-provided Agenda backend is also externally owned.

## In-process adapter

Implement `inProcessTasks<Schemas>()` in `@effex/tasks` as an adapter definition
with a typed token. On startup create a scoped FIFO and a supervised worker.
Accept validated snapshots into the FIFO without awaiting task execution.
Use one worker initially and a bounded FIFO: `maxPending` defaults to 1024,
may be set to a positive safe integer on `inProcessTasks`, and counts waiting
jobs, not the running job. A manual submission to a full queue rejects with an
explicit queue-full error before acceptance. A scheduled occurrence that finds
the queue full is not enqueued: report that occurrence once through the
owner's error handling and an error log, and continue scheduling future
occurrences. Do not silently drop it, block a timer indefinitely, or retry it.
Occurrences may overlap in the queue but are executed serially; no implicit
deduplication. Document FIFO admission, bounded capacity, no retries, and no
durability. The queue is process-local and accepted work is lost on a process
crash. No global mutable task registry.

Use Effect's clock/sleep and the normalized `Cron` to schedule occurrences.
`Cron.next` is strictly-after: calculate its first cursor as
`max(T, startFrom - 1ms)` when `startFrom > T`, or `T` otherwise. Wait for the
first eligible instant before running the first enqueue: `Effect.repeat`
runs its effect once before applying the schedule. Then repeat that
no-payload enqueue with `Schedule.cron(cron)`, which computes the next
instant from the current clock. An already-armed occurrence can wake late;
do not replay intervening ticks. Each process has its own scheduler, so
multiple instances may fire the same occurrence. Document this rather than
promising distributed scheduling.

Unit-test with a controlled clock, not real minutes of sleep. Verify raw five-
and six-field expressions and native results from `every`, invalid expressions, timezone selection,
future and past `startFrom`, boundary equality, invalid dates, startup
failure, first occurrence, stop, and interruption. Do not invent a biweekly
cron representation.

## BullMQ adapter

Create `packages/tasks-bullmq` as `@effex/tasks-bullmq`, depending on the public
task contract and BullMQ. Add a pinned, compatible BullMQ version to its
manifest, then update the lockfile with pnpm. BullMQ 6.7.10 was the latest
version checked when writing this plan; verify compatibility and its current
API before pinning. Use an owned `Queue` for submissions and an owned `Worker`
for execution; close both, but not a connection supplied by the host. A
worker may create its own blocking Redis connection even when passed a shared
client: do not claim all roles share a physical connection.

For persistent schedules, let `namespace` be the configured BullMQ queue
name or the required Agenda namespace. Use this same collision-free identity
on all instances:
`effex-schedule-${namespace.length}-${namespace}-${id.length}-${id}`.
Lengths are JavaScript string lengths and both parts follow the ASCII name
grammar above. The BullMQ scheduler ID and Agenda repeating job name use this
exact string. Never include a generated token, module object identity, process
ID, or startup time. Use a distinct `effex-task-${name.length}-${name}`
job-name prefix for manual tasks. Include the schedule ID in the schedule job's
internal routing marker, never in handler payload. Different schedules with
the same cron pattern remain distinct.

- Multiple instances may deliberately process the same persistent queue;
  that is not a duplicate registration. Reject repeated registration of the
  same adapter token in the same application, as `MessagingModule` does, and
  reject duplicate task or schedule IDs within that adapter registration.
  Never prohibit separate workers merely because they share storage.
- `trigger` uses `queue.add(manualJobName, validatedSnapshot)` with the
  prefixed name above and resolves only after Redis accepts the job. Surface
  connection and serialization failures.
- Worker processing looks up the registered task, validates the incoming
  envelope/JSON, dispatches through the shared task lifecycle, and resolves
  the BullMQ processor only after all scope finalizers succeed. Throw on
  failures so BullMQ marks the job failed or retries it. BullMQ expects an
  `Error` from the processor: preserve an existing `Error`; if user code
  throws another value, retain it as the error's `cause` and report the
  original to Effex error handling.
- Default to one attempt; permit adapter-level BullMQ retry/backoff options
  without adding retry behavior to core. Delivery is at least once, not exactly
  once. Document idempotent handlers and that successful side effects can be
  repeated after a crash before acknowledgement.
- Use `queue.upsertJobScheduler` with the stable ID above, the normalized
  cron text and timezone, and a job template
  carrying only the internal schedule routing marker. Compute the first
  eligible cron instant with the shared `Cron.next` cursor rule. BullMQ
  6.7.10's default repeat strategy chooses a date strictly after the greater
  of `now` and `startDate`; for a future first instant, pass
  `startDate: new Date(firstInstant - 1)` so that exact boundary is eligible.
  Do not set `immediately`. If registration runs past the calculated first
  instant, let BullMQ skip the missed occurrence instead of firing early.
  Verify this mapping with pinned-version Redis tests, including a future
  `startFrom` that matches the cron boundary and one that does not.
- Upserts from identical instances must leave one scheduler definition. Test
  simultaneous registration and restart at a schedule boundary. BullMQ's
  upsert may replace an already delayed job; document and test its behavior
  rather than claiming that an occurrence cannot be moved or missed. It also
  produces the next job as the previous one starts, so busy/offline workers
  can change timing.
- Do not remove persistent schedulers on ordinary shutdown. Initial scope does
  **not** automatically reconcile removed declarations across rolling
  deployments: document the exact scheduler ID and how an operator removes an
  obsolete scheduler before removing/renaming the task. Do not delete other
  applications' schedules or all Redis data. Test restart/upsert and the
  documented removal procedure.
- On shutdown stop pulling new jobs and await active workers before EventBus
  stops. On a crash BullMQ may redeliver stalled jobs. Propagate startup,
  worker, cleanup, and scheduler-registration errors.

Reference: [BullMQ Job Schedulers](https://docs.bullmq.io/guide/job-schedulers),
[connections](https://docs.bullmq.io/guide/connections), and
[graceful shutdown](https://docs.bullmq.io/guide/workers/graceful-shutdown).

## Agenda adapter

Create `packages/tasks-agenda` as `@effex/tasks-agenda`. Use Agenda's v6
backend interface: `agendaTasks<Schemas>({ backend, namespace })` accepts an
application-supplied `AgendaBackend` instance or visible DI token, requires the
stable `namespace` described above, and creates the adapter's own Agenda
instance. The host chooses and configures the backend;
the adapter does not depend on a particular database capability. The host owns
the supplied backend and its connection, including when that backend created
the connection itself. Prove the initial implementation with
`@agendajs/mongo-backend` and a real MongoDB instance, but do not claim
PostgreSQL, Redis, or custom backends work until they have equivalent live
verification.

`agenda@6.2.8` and `@agendajs/mongo-backend@4.0.5` were the latest versions
checked when writing this plan; the backend declares `agenda@6.2.8` and
`mongodb` 6 or 7 as peers. Verify compatible current versions before pinning,
update manifests first, and then update the pnpm lockfile. Agenda v6 requires
its backend as a separate package; do not assume the `agenda` package embeds
MongoDB.

- Register each task or schedule processor with `agenda.define`, using distinct,
  stable names for manual tasks and schedules. Agenda overwrites an existing
  definition of the same name; reject duplicate Effex registrations before
  calling `define` instead of silently replacing a handler.
- After validating and snapshotting JSON input, implement `trigger` through
  `agenda.now(name, payload)` or equivalent job creation and `save`; resolve
  only after persistence succeeds. The Promise-returning processor dispatches
  through the same Effex lifecycle and resolves only after its finalizers.
  Propagate handler/cleanup failures to Agenda and existing error reporting.
- Register a persistent no-payload cron job using the stable schedule job name
  above and `agenda.every` with normalized cron text, timezone and
  `skipImmediate: true`. Calculate
  the first eligible cron instant using the shared cursor rule and supply that
  _computed cron instant_ as `startDate`, not the original `startFrom`.
  Agenda's date constraint can clamp an earlier run to `startDate`; passing a
  non-cron `startFrom` directly can therefore schedule a non-matching instant.
  Verify boundary and delayed-registration behavior against the pinned
  version. Mongo `single` jobs are upserted by `{ name, type: "single" }`;
  the usual Agenda polling index is not a uniqueness constraint. For the Mongo
  example require a dedicated Agenda collection with a host-created partial
  unique index on `{ name: 1, type: 1 }` filtered to `type: "single"`. Do not
  modify indexes or delete records in a host's shared collection. Test two
  instances concurrently. If Mongo returns duplicate-key error 11000 during
  identical concurrent registration, perform at most three bounded rereads of
  the exact `{ name, type: "single" }` record and compare the canonical
  schedule ID, cron, timezone, and original `startFrom` stored in the
  internal marker. Treat an identical committed definition as success;
  propagate the original duplicate error if it remains absent, and fail
  explicitly on a conflicting definition. Do not catch other errors.
  Agenda's ordinary `single` upsert can update an already-existing definition
  without a duplicate-key error; it does not provide a general compare-and-swap
  guarantee. Require the operator to coordinate schedule configuration changes
  and ensure every worker uses identical definitions for a given ID; do not
  claim automatic protection against concurrent conflicting reconfiguration.
  Document whether re-registration can move an occurrence. Other host backends must provide
  equivalent atomic single-job uniqueness; this is a backend precondition,
  not something the generic Agenda interface can prove. Preserve schedules on
  shutdown and document exact, narrowly-scoped removal of an obsolete schedule.
- Respect Agenda's backend-specific persistence and lock behavior. Long jobs
  can outlive a lock and run again; document lock lifetime/renewal and
  idempotency, and test recovery without claiming exactly-once execution.
  Keep retry/backoff adapter-specific and disabled by default unless
  explicitly configured.
- Stop accepting work, then use Agenda's graceful drain behavior to wait for
  running jobs and release unstarted work before EventBus closes. Do not
  substitute `stop()` without verifying its treatment of in-flight jobs.
  Preserve the host-supplied backend/connection: verify the pinned version's
  ownership behavior and use the explicit no-close option where required.
  Propagate drain, background `error` events, and persistence failures rather
  than relying on Agenda's default no-op error listener.
- Apply the same all-workers registration and manual activation behavior
  described above; test actual unknown-job behavior rather than assuming it
  matches BullMQ.

Reference: [Agenda documentation](https://github.com/agenda/agenda) and its
[v6 migration guide](https://github.com/agenda/agenda/blob/main/docs/migration-guide-v6.md).

## Implementation sequence

Before each step, mark it `IN PROGRESS` in the [execution ledger](#execution-ledger)
and record the baseline. After every step or attempted step, update the row
with changed paths, exact commands and pass/fail counts, proof, and any
deviations. Format this plan with `pnpm exec oxfmt docs/plans/task-plan.md`
before starting another step. A blocked required gate is not a pass: record
it, keep later dependent steps pending, and ask the owner if a scope decision
is needed.

0. **Prerequisite, baseline and type spike.** Confirm Database Task 13 is
   implemented and all its verification passed; otherwise stop. Before
   modifying EventBus, run `pnpm --filter @effex/events bench:bus` three
   times and record synthetic timings and operation counts, including
   registered plain dispatch, constructor reads, and `serviceKey` reads.
   The completed class-service gate recorded synthetic plain-dispatch samples
   of 2099/2007/2027 ns/op (n=200x30), and constructor versus `serviceKey`
   medians of 2674/2558, 2539/2526 and 2539/2526 ns/op in alternating
   1000x10 blocks. These are historical evidence, not the new baseline. Build
   a minimal tsrs/effect-tsgo fixture for `TaskContext<typeof Model>`,
   `@Payload`, the schema registry, correlated trigger arguments and dynamic
   handles, including negative cases. Do not rely on the earlier scratch
   prototype as proof of the real public declarations.
1. **Workspace wiring.** Add all three package manifests, source entrypoints,
   `tsconfig.build.json` files using the shared module profile, and package
   dependencies. Add source aliases to `tsconfig.json` and `vitest.config.ts`,
   respecting longer-name alias ordering, and add independent package builds
   to `tsdown.config.ts`. Add BullMQ, Agenda, and the Mongo test backend only
   after their manifests change, using pnpm; keep the existing Effect pin.
   Build declarations with tsrs, not workspace source aliases. Use the
   `effect-api-table` skill to re-evaluate main-table `unhelpful` modules for
   each new package; skip the unlikely section unless the owner asks.
2. **Existing cron helper.** Move `packages/utils/src/lib/every.ts` and
   `packages/utils/test/every.test.ts` to `packages/tasks/src/lib/every.ts`
   and `packages/tasks/test/every.test.ts`. Keep the supported builder
   behavior and export it from `@effex/tasks` as specified above. Update the
   string assertions to test native `Cron` fields and next instants; prove
   `Schedule.cron(every(...))` works under a controlled clock. Test rejected
   intervals and unsupported `.at()` units at runtime and in types. Run
   `pnpm exec vitest run packages/tasks/test/every.test.ts` and `pnpm typecheck`;
   no task runtime or persistent backend is needed for this gate. Update
   this plan's links from the old helper and test paths to the moved files
   in the same step.
3. **Types and decorators.** Implement the schema registry, correlated trigger
   arguments, named task and separate schedule decorators, task-specific
   schema `Payload` integration, and validation. Add type-error tests and
   runtime registration tests before adding adapters. Reject conflicting
   decorators, mismatched schemas, invalid JSON/cron, and invalid start dates.
   Test the shared cron normalizer and persistent-format restrictions in
   `packages/tasks/test/schedule.test.ts` without running any backend:
   `pnpm exec vitest run packages/tasks/test/schedule.test.ts`.
4. **Task runtime.** Implement `TaskLifecycle`, `TaskModule`, `@UseTasks`,
   `TaskService`, manual activation, and owner-scoped adapter resolution.
   Implement the EventModule-owned dynamic registration revision and staged
   core DI acquisition described above. Keep the actual worker in its
   application-owned task scope; use `BackgroundWork` only to observe it.
   Acquire workers through the CLI-skippable background callback. Add
   lifecycle, middleware, DI, scoped finalizer, staged/committed registration,
   rollback, fatal-worker reporting, activation, CLI and actual application
   shutdown-order tests with a fake adapter.
   Exercise compiled `serviceKey` dependencies of declared and dynamic
   handlers through the real compiler harness: one owner-visible dependency
   resolves, and a sibling-private dependency rejects before publication.
   Vitest decorator lowering alone does not emit these facts.
5. **In-process adapter.** Implement the FIFO, asynchronous submission,
   supervised worker and clock-driven schedules. Prove that submission
   resolves before a blocked handler finishes, failure is reported, the next
   task still runs, capacity is enforced, and accepted work drains before
   EventBus stops.
6. **BullMQ adapter.** Add the queue/worker and persistent scheduler logic.
   Cover mocked failure paths and live Redis execution, retries,
   acknowledgement after finalizers, restart/upsert, and worker shutdown. Do
   not present mocked results as proof of distributed behavior.
7. **Agenda adapter.** Implement the host-backend integration and scoped
   processor after the shared contract and BullMQ adapter. Verify submission,
   schedules, retries, lock recovery, worker readiness, and graceful drain
   against a real MongoDB backend, including identical duplicate-key recovery.
8. **Docs and scaffolding.** Add public package READMEs with working examples,
   user-visible errors, adapter differences, timezone/missed-run behavior,
   JSON restrictions, and scheduler removal. Update `docs/PACKAGES.md`,
   `docs/ARCHITECTURE.md`, and `docs/ROADMAP.md` to reflect implemented
   boundaries, and refresh the adoption tracker with the `effect-api-table`
   skill as production imports change; preserve the Database prerequisite and
   all existing worktree edits. The roadmap requests a CLI queue choice: add
   a `tasks` capability with in-process, BullMQ, and Agenda adapters to
   `apps/effex` module/feature scaffolding, its capability definitions,
   templates, docs, and compile tests.

## Verification gates

Run the smallest focused commands during each phase, then the full boundary
gate. Suggested focused commands after files exist:

```sh
pnpm exec vitest run packages/tasks/test
pnpm exec vitest run packages/tasks-bullmq/test
pnpm exec vitest run packages/tasks-agenda/test
pnpm typecheck
pnpm docs:check
pnpm exec oxfmt --check
```

Add focused tests for:

- Schema registry inference, incorrect names/inputs, encoded versus decoded
  types, schema identity/coverage, duplicate names, mutually exclusive
  decorators, JSON-encoded type constraints, no schedule payload, token type
  preservation, dynamic typed handles, known-name mismatch not falling through
  a generic overload, and function-property handler constraints rejecting both
  wider and narrower incompatible schemas.
- Runtime registration after startup for both predeclared and arbitrary
  names, programmatic schedules, a handler class declared after bootstrap,
  owner-visible constructor and compiled `serviceKey` DI,
  handler/module/global middleware order, schema decoding,
  conflicting registrations, concurrent duplicate calls, rollback after
  acquisition failure, rollback after schedule persistence failure, idempotent
  retry after failure, uncertain remote outcomes, shutdown during a transaction,
  and rejection while stopping. Prove older routes and another application's
  metadata snapshot are unchanged.
- Registration revision updates to static and dynamic EventBus routes,
  owner lookup, exact/pattern selection and cached prepared dispatches.
  Prove dispatch concurrent with registration sees either the old complete
  revision or the new complete revision, never a partial one; verify
  `EventBus.stop()` and drain apply to dynamic routes.
- Sync, Promise, Effect and generator handler paths; DI; middleware order;
  error identity; per-invocation stores; finalizers on success, failure and
  interruption; isolated overlapping invocations.
- Acceptance versus completion, unknown/stopped adapter, JSON rejection and
  payload snapshot, failed submission, fatal worker failure after Promise
  bootstrap, error-handler/no-handler reporting, observable failed state,
  CLI skip, handler failure isolation and subsequent work.
- Controlled-clock schedule firing, no immediate or post-stop firing, absent
  schedule payload, invalid cron/timezone, conflicting zones, native and
  five-/six-field input, missed-run behavior, explicit persistent IDs,
  nonportable day/weekday combinations and overlap policies rejected before
  persistent calls, local DST transitions, and
  `startFrom` in the future, past, at a cron boundary, and as an invalid or
  subsequently mutated date. Verify `T` separately for manual activation and
  scheduling on already active workers.
- Queue saturation rejects manual submission before acceptance and reports
  dropped scheduled occurrences; accepted FIFO work drains correctly.
- Pending local jobs at shutdown, BullMQ and Agenda in-flight shutdown,
  background-supervisor closure before module stop, worker-observer
  interruption without worker interruption, failed job and cleanup causing no
  successful acknowledgement, retries and finalizer timing.
- Manual activation before fetching pre-existing persistent jobs, idempotent
  activation, prompt rejection before readiness, retry after readiness,
  activation failure and shutdown; prove runtime handlers can be re-registered
  after restart before processing resumes on each worker.
- Two BullMQ instances upserting the same schedule, restart without duplicate
  scheduler definitions, both workers programmatically registering equivalent
  handlers before submission, an unprepared worker explicitly failing rather
  than acknowledging a job, restart/re-registration, and the explicit
  stale-scheduler removal procedure.
- Real Redis with an isolated unique queue name: accepted job reaches the
  worker, failed job is retried when configured, scheduled job executes, and
  resources close. Never flush a shared Redis database. If Redis is
  unavailable, report the live gate as **not run**, not as passed.
- Real MongoDB with a unique, test-owned database or collection: prove Agenda
  acceptance, schema validation, scheduled execution, `startFrom`, concurrent
  repeat registration, failure/retry, lock recovery, and graceful shutdown.
  Never clear a shared database. If MongoDB is unavailable, report the live
  gate as **not run**, not as passed. Verify the host-owned backend stays open.
- Independent package builds and actual generated scaffolds compiling/linting,
  not just TypeScript workspace aliases.

Live suites must use explicit `EFFEX_TEST_REDIS_URL` and
`EFFEX_TEST_MONGODB_URI` environment variables; never assume or modify a local
service. When the relevant variable/service is absent, skip that live suite
and report it as **not run**, without printing connection strings. A
unit/type/build-only pass is **partial: unit-verified**, not a completed or
live-certified feature. Completion requires both independent live gates to
pass: BullMQ against Redis and Agenda against MongoDB. Report each adapter's
status separately; do not mark an unavailable gate as passed.

After implementation rerun the same EventBus component benchmark against the
baseline and changed code using identical workloads and warmups. The helper
produces `n=200x30` samples sequentially within a run; use separate baseline
and changed worktrees and run at least three alternating baseline/changed
pairs to interleave at the run level. Preserve user work and do not use
destructive Git commands. Report the operation count and synthetic
per-operation results; do not present them as application speedups.

Finally run `pnpm check` because this crosses runtime and policy boundaries,
plus `pnpm docs:check`. Preserve and report any pre-existing failures. The
feature is complete only when all three adapters, runtime handler registration,
manual and scheduled triggers, typing, error handling, cleanup, public docs, and
scaffolding meet these gates.

## Execution ledger

| Step | Scope                                          | Status   | Paths, commands/results, proof and deviations       |
| ---- | ---------------------------------------------- | -------- | --------------------------------------------------- |
| 0    | Database prerequisite, baseline and type spike | DEFERRED | Task 13 is not verified; no task implementation run |
| 1    | Workspace wiring                               | TODO     | Not started                                         |
| 2    | Native Cron builder                            | TODO     | Not started                                         |
| 3    | Types, decorators and normalization            | TODO     | Not started                                         |
| 4    | Runtime, registration and lifecycle            | TODO     | Not started                                         |
| 5    | In-process adapter                             | TODO     | Not started                                         |
| 6    | BullMQ adapter                                 | TODO     | Not started                                         |
| 7    | Agenda adapter                                 | TODO     | Not started                                         |
| 8    | Docs and scaffolding                           | TODO     | Not started                                         |
