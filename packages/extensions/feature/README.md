# @efkit/feature

[![npm](https://img.shields.io/npm/v/@efkit/feature/alpha)](https://www.npmjs.com/package/@efkit/feature)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/feature)

`@efkit/feature` turns a flag service into services an application already
knows how to read. A feature is a typed token: `Feature.enable` and
`Feature.variant` declare it, `@UseFeatures` registers it on a module, and
`yield* featureKey(MyFeature)` reads the branch the adapter selects. One
adapter serves the application, a decision holds for one event, and an adapter
failure or an unknown value selects the default.

```ts
import { Module, serviceKey, UseLayer } from "@efkit/core";
import {
  databaseFeatureFlags,
  Feature,
  featureKey,
  UseFeatureFlags,
  UseFeatures,
} from "@efkit/feature";
import { Effect } from "effect";

const FastRefunds = Feature.enable("payments.fast-refunds", FastRefundService, SlowRefundService);

const Checkout = Feature.variant("checkout.experiment", {
  variants: {
    control: CheckoutV1,
    redesigned: function* () {
      return yield* serviceKey(CheckoutV2);
    },
    pilot: Effect.succeed(new PilotCheckout()),
  },
  default: "control",
});

class CheckoutService {
  *quote(cart: Cart) {
    const checkout = yield* featureKey(Checkout);
    return checkout.quote(cart);
  }
}

@Module()
@UseLayer(CheckoutV1)
@UseLayer(CheckoutService)
@UseFeatures({ features: [Checkout, FastRefunds] })
class PaymentModule {}

@Module()
@UseFeatureFlags({ adapter: databaseFeatureFlags({ load, refresh: "30 seconds" }) })
@UseModule(PaymentModule)
class AppModule {}
```

`yield* featureKey(Checkout)` resolves to `CheckoutV1`, `CheckoutV2` or
`PilotCheckout`, so `quote` is typed from the declaration. `featureKey` is
`serviceKey` under another name: the compiler gives its calls their receiver
as it does for any alias.

## Branches

A branch is one of three forms, and each is a singleton built once when the
application starts, in the scope of the module that registers the feature.

| Form                                      | Resolves to                                             |
| ----------------------------------------- | ------------------------------------------------------- |
| A token, such as a class or `createToken` | The provider of that token, which the application gives |
| A generator                               | What it returns, reading the module's providers         |
| An Effect                                 | What it succeeds with                                   |

The names of `variants` are the values an evaluation may select: an evaluation
that answers a string, a number or a boolean selects the branch of that name.
Anything else selects `default`, which must name one of the branches.
`Feature.enable(key, on, off)` is
`Feature.variant(key, { variants: { true: on, false: off }, default: "false" })`.

A token branch names a provider the module can reach. A branch that names no
provider, a feature registered on two modules and a token branch that names a
request provider each fail startup.

## One decision per operation

A feature has the `request` lifetime: the adapter evaluates it once per DI
operation, and every reader in that operation shares the branch. A dispatched
event is an operation, and so is each module's `execute` hook; the start and
ready hooks are not, and a read there fails with `has request lifetime and
needs an active operation`. A child dispatch shares the operation of the event
that started it.

`evaluate(key, subject)` may answer a value, a Promise, an Effect or a
generator. A failure of any of them selects the default, as does an unknown
flag or a value no branch names.

## The adapter

`UseFeatureFlags` declares the application's one adapter, once, on any module.
The module it registers is global, so a module with features imports nothing;
an application with features and no `UseFeatureFlags` fails startup with
`Missing provider: FeatureFlagAdapter`, and a second `UseFeatureFlags` fails
startup too. The options are an object or a generator that reads the declaring
module's providers, and they name one of two things:

- An instance of `FeatureFlagAdapter`, which the application constructed.
- An `AdapterDefinition`, the token and provider an adapter function returns.
  Its provider builds the adapter in the declaring module's scope when the
  application acquires it, and its `dispose` runs at shutdown.

```ts
/** Each row as a flag: its key with its boolean or branch name. */
const toFlags = (rows: FeatureFlag[]) =>
  Object.fromEntries(rows.map(({ key, value }) => [key, value]));

@UseFeatureFlags(function* () {
  const database = yield* serviceKey(MikroOrmDatabase);
  return {
    adapter: databaseFeatureFlags({
      load: () => database.fork((em) => em.findAll(FeatureFlag).then(toFlags)),
      refresh: "30 seconds",
    }),
  };
})
```

## Write an adapter

Extend `FeatureFlagAdapter`. `evaluate(key, subject)` reads the flag service
and answers a boolean for a switch or a branch name for a variant, as a value, a
Promise, an Effect or a generator. It cannot read tokens, so an adapter closes
over its client. Pass an instance to `UseFeatureFlags`, or return an
`AdapterDefinition` whose provider creates the client when it acquires and
closes it in `dispose`, as `launchDarkly` does.

```ts
import type { FeatureSubject } from "@efkit/feature";
import { FeatureFlagAdapter } from "@efkit/feature";

class FileFlags extends FeatureFlagAdapter {
  constructor(private readonly flags: Readonly<Record<string, boolean | string>>) {
    super();
  }

  evaluate(key: string, subject: FeatureSubject) {
    return this.flags[key];
  }
}

@UseFeatureFlags({ adapter: new FileFlags(flags) })
```

## The subject

The adapter evaluates each feature for the event the decision is made for. A
subject is the event's `id`, `source`, `type`, `subject` and `time`, its
extension attributes such as `correlationid`, and its `actor`:
`{ id, displayname? }`, which the stage that authenticates stores on the
context as the validate stage stores `payload`. The envelope's `specversion`,
media types and `data` are left out. A child dispatch inherits the actor of its
parent, and an operation without an event, such as an `execute` hook, gives the
actor alone.

## Database adapter

`databaseFeatureFlags({ load, refresh })` returns an adapter that keeps the
flags of `load`: a record of a key with a boolean or a branch name, read with
the application's ORM as a value, a Promise, an Effect or a generator. An
evaluation never waits for a query. It answers from the flags it holds: the
first evaluation starts the first read in the background, so the operations
until it answers select the default branch, and each evaluation after `refresh`
has elapsed reads again the same way. A read that fails, or answers a flag that
is neither a boolean nor a branch name, keeps the flags it has. Omitted,
`refresh` reads once.

```ts
@Module()
@UseMikroOrm({ entities: [FeatureFlag], dbName: ":memory:", driver: SqliteDriver })
@UseFeatureFlags(function* () {
  const database = yield* serviceKey(MikroOrmDatabase);
  return {
    adapter: databaseFeatureFlags({
      load: () => database.fork((em) => em.findAll(FeatureFlag)),
      refresh: "30 seconds",
    }),
  };
})
class AppModule {}
```

Two more adapters are packages of their own:
[`@efkit/feature-launchdarkly`](https://github.com/efkit-ts/efkit/blob/next/packages/extensions/feature-launchdarkly/README.md)
and
[`@efkit/feature-unleash`](https://github.com/efkit-ts/efkit/blob/next/packages/extensions/feature-unleash/README.md).

## Testing

Pass an instance whose `evaluate` answers what a test needs. A test that
expects the default leaves the adapter failing or answering an unknown value.

```ts
class AlwaysPilot extends FeatureFlagAdapter {
  evaluate(key: string) {
    return "pilot";
  }
}

@UseFeatureFlags({ adapter: new AlwaysPilot() })
```

See the [`@efkit/feature` reference](/api/feature/).
