# Feature flag guidelines

Inherit [package guidelines](../../AGENTS.md) and
[repository guidelines](../../../AGENTS.md). Build from core decorators, as
`@efkit/cache` does, and add no concept core already has.

## Declaration and registration

- `Feature.enable` and `Feature.variant` are the only constructors. Each creates
  the token with `createToken(key)`, so a missing provider names the key, and
  records the declaration in the package-owned map of
  `services/feature-declarations.ts`.
- `UseFeatures` is a `statics-first` decorator that composes `UseLayer`. Per
  feature it registers a singleton per branch, one adapter handoff and one
  `request` provider. Add no provider, plan or reader beyond these.
- A branch is a class or symbol token, a generator or an Effect, told apart at
  runtime by its prototype and by `Effect.isEffect`. A token branch is the
  provider behind the token: never copy or wrap what it provides.
- `featureKey` is `serviceKey` under another name, the alias the compiler's
  rule depends on. Do not give it a body of its own.

## The decision

- `branchOf` is the whole decision rule for both constructors: a string, a
  number or a boolean selects the branch of that value, anything else the
  default. A failure of any `InvocationResult` form selects the default.
- The subject is a projection of the running lifecycle context, read through an
  Effect because a bare reference resolves as a token: the event's attributes
  without `data`, then `actor`. Add no provider for it.
- Evaluate once per operation. Do not cache a decision beyond the `request`
  lifetime, and do not add timeouts, retries or percentage rollouts.

## Adapters

- `FeatureFlagAdapter` has `evaluate` alone. An instance is bound as it is; a
  definition is built in the declaring module's scope and disposed at shutdown.
- `FeatureFlagsModule` admits one registration and binds the adapter in a
  global module, so a module with features imports nothing.
- An adapter cannot read tokens. It closes over its client; what needs a
  provider is resolved in the options generator or in the definition's provider.
- `databaseFeatureFlags` answers from the flags it holds and reads in the
  background with the services of the evaluation that started the read. Keep a
  read out of the evaluation's wait.
