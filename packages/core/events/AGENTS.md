# Event and middleware guidelines

Inherit [package guidelines](../../AGENTS.md) and
[repository guidelines](../../../AGENTS.md). Use core DI, metadata and lifecycle scopes.

## Registration and ownership

- Register handlers explicitly through EventModule options. Each event has one
  handler; a handler cannot belong to different modules or also be a module.
- Validate routes, ownership, lifecycle declarations and methods during bootstrap.
- `@UseMiddleware` applies to handler classes only. A module declares middleware
  in the `middleware` option of its EventModule registration. Reject a module
  class that carries `@UseMiddleware`.
- Module middleware applies only to handlers owned by that module, not imported
  modules. Handler middleware applies only to its handler.
- App-wide middleware is declared only in the `events.middleware` application
  setting and EventModule owns its instances, so their dependencies must be
  visible to EventModule. Reject a class declared both app-wide and on a
  module, and multiple scopes for a handler; preserve supported repeat
  registrations.
- Each class a registration names is built in that registration owner's scope
  with `context.useLayer(Class, registration)`. EventModule receives instances
  only and never resolves an importer's services itself.
- Attachment scope controls applicability, not a new instance per dispatch.
- Require @Middleware on attached middleware. Read @OnStage only from marked
  classes, including bases; unmarked base methods still shadow inherited names.
  Stages must be public instance methods, not static methods, fields or accessors.
  Non-callable implementations use TypeError. Modules require @Module.

## Order and reusable definitions

- Stages follow configured order. Before scope order: app-wide, module, handler.
  After scope order: handler, module, app-wide.
- Preserve decorator source order, method declaration order and list order for
  app-wide middleware, including inherited-method shadowing.
- Reuse app-wide/module stage selections and bound wrappers only for the same
  instance and function. Do not cache contexts, results or executed Effects.

## Execution

- Preserve direct values, Promises, Effects and sync/async generator results,
  including Promise-wrapped generators. Reuse core invocation normalization.
  Execute Effects in the current lifecycle fiber and scope, not a second runtime.
- Set handler results before after hooks; allow after hooks to transform them.
- Failure skips later stages; after hooks are not finalizers. Scoped resources
  remain alive through after stages and release on success, failure or interruption.
- Stores are per execution, including nested/overlapping/repeated/failed dispatches.
- A route runs in the Effect context of its owner module for Effect-key
  providers and native Layers (`ModuleEffectContext`). Project inside the
  operation and deadline wrappers, at execution time; an owner that sees no
  capability key keeps the path without projection.
- Both dispatch APIs participate in stop/drain. Reject new dispatches before
  draining and release handler dependencies only after active dispatches settle.
- Preserve concurrent drain behavior and failure aggregation without replaying
  completed failures. Do not claim cancellation for non-cancellable Promise work.
- Keep traces free of payloads/results/original errors; caller errors retain identity.
- Do not impose retries, pub/sub, transport or separate HTTP execution. Execution
  budgets are opt-in, per dispatch, per handler or application-wide through
  `events.timeout`; dispatch without one keeps the existing path.
