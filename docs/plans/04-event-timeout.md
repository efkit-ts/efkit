# Plan 04: event execution timeout

**Status: plan.** Proposed work for [ROADMAP](../ROADMAP.md) item 04.
Orchestrator: [foundation 03–07](./foundation-03-07.md). Run after item 03,
because both items edit `#runRoute`.

## Every task ends the same way

Details: [per-task procedure](./foundation-03-07.md#per-task-procedure).

1. Targeted tests, then `pnpm typecheck`, `pnpm lint`,
   `pnpm exec oxfmt <changed files>`, `pnpm format:check`, `pnpm docs:check`.
2. Benchmark gate `bench:bus` ([procedure](./foundation-03-07.md#benchmark-gate);
   record the baseline **before** editing), then `pnpm benchmark:verify`.
3. Docs edits listed per task.
4. ROADMAP: set the item 04 status paragraph to the task's **Status line**
   ([rules](./foundation-03-07.md#updating-the-roadmap)).
5. Adoption: `node .agents/skills/effect-api-table/scripts/refresh.mjs`, add
   the task's note, then `refresh.mjs --check`
   ([rules](./foundation-03-07.md#updating-the-adoption-tracker)).
6. `git add <this task's files>`, then `git commit` with the task's message and
   `Roadmap 04.x.` plus the benchmark medians in the body. `git status --short`
   must be empty.

## Background

- Every dispatch API reaches `#runRoute` in
  [event-bus.ts](../../packages/events/src/services/event-bus.ts):
  `dispatch`/`dispatchEffect`, `prepareMessageDispatch`, `prepareEvent` and
  `dispatchMessageContextEffect`. Owned children go through
  `#dispatchChildRoute`. In both, `metadata.timestamp` already holds the
  current `Clock` time, read with `fiber.getRef(Clock.Clock)`.
- Failures reach callers through `dispatchEffect`, which sends the cause to
  `errorHandlers` (`reportError`) and re-fails with the same cause.
  Interrupt-only causes skip error handlers.
- `@On(event, options: EventOrder)` is in
  [on.ts](../../packages/events/src/decorators/on.ts). `EventOrder` has
  `prepend` and `priority`. Its metadata keys are in
  [metadata-keys.ts](../../packages/events/src/metadata/metadata-keys.ts).
  `descriptorFor` in
  [route-descriptors.ts](../../packages/events/src/events/route-descriptors.ts)
  turns them into a `RouteDefinition`;
  [build-event-bus.ts](../../packages/events/src/events/build-event-bus.ts)
  turns that into a `Route`, which the EventBus constructor binds into a
  `DispatchRoute` (`{ name, execute }`).
- `Effect.timeoutOrElse(effect, { duration, orElse })` interrupts the source
  when time is up, waits for its finalizers, then runs `orElse`. That is the
  required order: request interruption, wait for scoped cleanup, report.
  `Duration.Input` accepts strings like `"2 seconds"`, and `Duration.toMillis`
  converts. `client-grpc` already does this
  ([grpc-client.ts](../../packages/client-grpc/src/services/grpc-client.ts)).
- Test setup is as in [events.test.ts](../../packages/events/test/events.test.ts):
  `@On(...)` classes, `@UseModule(EventModule.configure(() => ({ handlers })))`,
  `bootstrap` from `@efkit/app/host`, `app.get(EventBus)`. Vitest does not run
  the compiler's `serviceKey` rewrite. A handler that needs the bus for a
  nested dispatch reads `yield* serviceKey(EventBus, this)` and declares its
  facts with
  `Object.defineProperty(Handler, Symbol.for("efkit:service-dependencies"), { value: Object.freeze({ dependencies: () => [EventBus] }) })`
  (see [nested.test.ts](../../packages/events/test/nested.test.ts) for how
  existing tests dispatch children).

**Deadline model.** An absolute deadline in epoch milliseconds lives in the
fiber reference `CurrentDeadline`. A dispatch computes
`deadline = min(inherited, now + callerBudget, now + handlerBudget)`. It wraps
the execution only when its own budget is strictly earlier than the inherited
deadline. A child never extends its parent: the parent's own `timeoutOrElse`
still interrupts it. Dispatch with no budget never reads the reference and
keeps today's path.

## 04.1 Caller execution budget

**Goal.** `bus.dispatchEffect(event, { timeout: "1 second" })` and every other
dispatch API that takes `EventDispatchOptions` accept a budget. On expiry the
work is interrupted, scoped cleanup finishes, and the caller and error
handlers receive `EventTimeoutError`.

**Steps.**

1. `packages/events/src/errors/event-timeout-error.ts`:

   ```ts
   import { Schema } from "effect";

   export class EventTimeoutError extends Schema.TaggedError<EventTimeoutError>()(
     "EventTimeoutError",
     { event: Schema.String, timeout: Schema.Number },
   ) {}
   ```

   `timeout` is the budget in milliseconds that expired. Export the class from
   [index.ts](../../packages/events/src/index.ts). The precedent for this
   error style is
   [jwt-bearer-policy.ts](../../packages/http/src/middleware/jwt-bearer-policy.ts).

2. `packages/events/src/events/current-deadline.ts`:

   ```ts
   export const CurrentDeadline = Context.Reference<number | undefined>(
     "efkit/events/CurrentDeadline",
     { defaultValue: () => undefined },
   );
   ```

3. `packages/events/src/events/to-budget.ts`:

   ```ts
   export function toBudget(input: Duration.Input, label: string): number {
     let millis: number;
     try {
       millis = Duration.toMillis(input);
     } catch {
       millis = Number.NaN;
     }
     if (!(millis >= 0)) {
       throw new TypeError(`${label} must be a non-negative duration`);
     }
     return millis;
   }
   ```

4. `packages/events/src/events/apply-deadline.ts`:

   ```ts
   export function applyDeadline<A, E, R>(
     execution: Effect.Effect<A, E, R>,
     event: string,
     now: number,
     inherited: number | undefined,
     ...budgets: readonly (number | undefined)[]
   ): Effect.Effect<A, E | EventTimeoutError, R> {
     let deadline = inherited;
     for (const budget of budgets) {
       if (budget !== undefined && (deadline === undefined || now + budget < deadline)) {
         deadline = now + budget;
       }
     }
     if (deadline === undefined || deadline === inherited) {
       return execution;
     }
     const remaining = Math.max(0, deadline - now);
     return Effect.timeoutOrElse(Effect.provideService(execution, CurrentDeadline, deadline), {
       duration: Duration.millis(remaining),
       orElse: () => Effect.fail(new EventTimeoutError({ event, timeout: remaining })),
     });
   }
   ```

5. [types/events.ts](../../packages/events/src/types/events.ts): add
   `readonly timeout?: Duration.Input;` to `EventDispatchOptions`
   (`import type { Duration } from "effect"`).
6. `#runRoute` in [event-bus.ts](../../packages/events/src/services/event-bus.ts),
   inside `Effect.withFiber`:
   - Declare `let budget: number | undefined;` next to `let metadata`.
   - Inside the existing `try`, after `metadata` is built:
     `budget = options?.timeout === undefined ? undefined : toBudget(options.timeout, "Event dispatch timeout");`.
     The existing `catch` turns a throw into `Effect.fail`.
   - Replace the final return (03.4 shape) with:

     ```ts
     let execution = route.execute((store) => {
       /* unchanged body */
     });
     if (budget !== undefined) {
       execution = applyDeadline(
         execution,
         route.name,
         metadata.timestamp,
         fiber.getRef(CurrentDeadline),
         budget,
       );
     }
     return parent === undefined && this.operations ? this.operations.run(execution) : execution;
     ```

     The operation wrapper from 03.4 stays outermost, so request cleanup still
     runs after a timeout.

7. `#dispatchChildRoute`: same treatment. Compute
   `budget = options?.timeout === undefined ? undefined : toBudget(...)`
   inside the existing closed check, wrapping a throw in `Effect.fail`. Then
   `applyDeadline(route.execute(...), route.name, metadata.timestamp, fiber.getRef(CurrentDeadline), budget)`
   when `budget !== undefined`.

**Tests.** New `packages/events/test/timeout.test.ts`. Use real time with wide
margins (`"20 millis"` budgets; assert a completion bound of under 1 second).

1. A handler returning
   `Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => { cleaned = true; })))`:
   `bus.dispatchEffect("slow", { timeout: "20 millis" })` fails with an
   `EventTimeoutError` matching `{ _tag: "EventTimeoutError", event: "slow", timeout: 20 }`,
   and `cleaned` is already `true` when the failure is observed.
2. A middleware `before` stage adds a scoped finalizer
   (`Effect.addFinalizer`). It runs before the caller observes the timeout.
   See existing middleware tests for `@Middleware`/`@OnStage` setup.
3. Shortening: the parent runs with `{ timeout: "1 second" }` and dispatches a
   never-ending child with `{ timeout: "20 millis" }`. The parent receives the
   child's `EventTimeoutError` (`event` is the child's name) well under 1 second.
4. No extension: the parent runs with `{ timeout: "30 millis" }` and dispatches
   a never-ending child with `{ timeout: "10 seconds" }`. The failure arrives in
   under 1 second with the parent's `event`.
5. Prepared dispatch: a dispatcher from
   `bus.prepareMessageDispatch(handlers, { timeout: "20 millis" })` honors the
   budget. Copy the call shape from an existing prepared-dispatch test
   (`grep -rn prepareMessageDispatch packages/*/test | head`).
6. Cancellable Promise work: the handler returns
   `Effect.tryPromise((signal) => new Promise((_, reject) => signal.addEventListener("abort", () => { aborted = true; reject(new Error("aborted")); })))`.
   After the timeout, `aborted` is `true`.
7. An `errorHandlers` entry decorated to match `EventTimeoutError` (see
   [on-error.ts](../../packages/events/src/decorators/on-error.ts)) receives
   the error.
8. `{ timeout: "-1 millis" as never }` fails with
   `Event dispatch timeout must be a non-negative duration`.

**Command.** `pnpm vitest run packages/events`.

**Docs.**

- [README.md](../../README.md): find the dispatch documentation with
  `grep -n "dispatchEffect" README.md` and add `#### Execution budgets`. Cover
  the `timeout` dispatch option, `EventTimeoutError`, shortening without
  extension for nested dispatch, cleanup before the failure is reported, raw
  Promises stopping only if they honor the abort signal, and adapters keeping
  their own connection, idle and stream timeouts.
- [request-lifecycles.md](../request-lifecycles.md): one paragraph near the
  error-handler section stating that `EventTimeoutError` uses the same error
  path.
- [packages/events/AGENTS.md](../../packages/events/AGENTS.md): replace
  "Do not impose retries, pub/sub, transport, timeout or separate HTTP
  execution." with "Do not impose retries, pub/sub, transport or separate HTTP
  execution. Execution budgets are opt-in; dispatch without one keeps the
  existing path."

**Status line.** `**Status.** Done: 04.1. Next: 04.2. Plan: [04](./plans/04-event-timeout.md).`

**Adoption.** Refresh (no new module). Add under **In use**:

> **Event budgets:** `Effect.timeoutOrElse` with `Duration` bounds opt-in event
> executions, waits for scoped cleanup, then reports `EventTimeoutError`
> through the existing error path.

**Commit.** `feat(events): add caller execution budgets to dispatch`

## 04.2 Handler execution budget on `@On`

**Goal.** `@On("orders:rebuild", { timeout: "2 seconds" })` gives the handler
one budget for its middleware and work. A caller can shorten it, never extend
it.

**Steps.**

1. [types/events.ts](../../packages/events/src/types/events.ts):
   `export interface EventOptions extends EventOrder { readonly timeout?: Duration.Input; }`.
   Export the type from the package index next to `EventOrder`. Add
   `readonly timeout?: number;` to `RouteDefinition` and `Route`.
2. [metadata-keys.ts](../../packages/events/src/metadata/metadata-keys.ts): add
   `timeout: createToken<number>("events:timeout"),`.
3. [on.ts](../../packages/events/src/decorators/on.ts):
   - Signature `On(event: string, options: EventOptions = {})`.
   - Call `registrationOrder({ prepend: options.prepend, priority: options.priority })`,
     or check that `registrationOrder` ignores extra keys. Do not pass
     `undefined` values if its validation rejects them.
   - Convert eagerly, before the returned decorator:
     `const timeout = options.timeout === undefined ? undefined : toBudget(options.timeout, "@On timeout");`.
   - In the returned decorator, after the matcher `SetMetadata`:
     `if (timeout !== undefined) { SetMetadata(eventMetadata.timeout, timeout)(target); }`.
4. `descriptorFor` in [route-descriptors.ts](../../packages/events/src/events/route-descriptors.ts):
   `const timeout = metadata.get(eventMetadata.timeout, handler);` and add
   `...(timeout === undefined ? {} : { timeout })` to **both** returned
   objects (the replacement branch and the normal branch).
5. [build-event-bus.ts](../../packages/events/src/events/build-event-bus.ts):
   in the routes map entry, add
   `...(descriptor.timeout === undefined ? {} : { timeout: descriptor.timeout })`.
6. [event-bus.ts](../../packages/events/src/services/event-bus.ts):
   - `interface DispatchRoute`: add `readonly timeout?: number | undefined;`.
   - Pass `timeout: route.timeout` wherever a `DispatchRoute` is built from a
     route: the constructor (`this.#bind(event, { name, execute, timeout: route.timeout })`),
     `#childFactory` (`{ name, execute, timeout: bound.timeout }`),
     `#prepareEnveloped` (`timeout: route.timeout`) and `prepareEvent`
     (`timeout: definition.timeout`). `BoundRoute` already includes `timeout`
     because it is derived from `Route`.
   - In `#runRoute` and `#dispatchChildRoute`, change the 04.1 condition to
     `if (budget !== undefined || route.timeout !== undefined)` and call
     `applyDeadline(execution, route.name, metadata.timestamp, fiber.getRef(CurrentDeadline), budget, route.timeout)`.

**Tests.** Add to `packages/events/test/timeout.test.ts`:

1. `@On("rebuild", { timeout: "20 millis" })` with a never-ending handler: a
   dispatch without options fails with `EventTimeoutError` (`event: "rebuild"`,
   `timeout: 20`).
2. A caller `{ timeout: 5 }` (milliseconds) fails first (`timeout: 5`). A caller
   `{ timeout: "10 seconds" }` still fails at the handler's 20 ms.
3. A middleware `before` stage that sleeps `"50 millis"`, with a handler budget
   of `"20 millis"`, times out. Middleware counts toward the budget.
4. `@On("x", { timeout: "not a duration" as never })` throws `TypeError`
   (`@On timeout must be a non-negative duration`) at decoration.
5. A budgeted handler that finishes in time returns its result.
6. A budgeted handler reached as an owned child (`dispatchOwnedChild`), if an
   existing test shows how to call it, honors its budget.

**Command.** `pnpm vitest run packages/events`.

**Docs.** README `#### Execution budgets`: add the `@On` `timeout` option, and
state that the budget covers middleware and the handler and that the shortest
budget wins.

**Status line.** `**Status.** Done. Plan: [04](./plans/04-event-timeout.md).`
Change the mermaid node to `n04["04 Event timeout policy (done)"]`.

**Adoption.** Refresh (no new module). Extend the 04.1 note: "`@On` accepts
the same `Duration` input as a handler budget, converted once at decoration."

**Commit.** `feat(events): add handler execution budgets to @On`
