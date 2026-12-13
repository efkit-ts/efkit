# @efkit/feature-launchdarkly

[![npm](https://img.shields.io/npm/v/@efkit/feature-launchdarkly/alpha)](https://www.npmjs.com/package/@efkit/feature-launchdarkly)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/feature-launchdarkly)

`launchDarkly(sdkKey, options?)` is the [feature flag](https://github.com/efkit-ts/efkit/blob/next/packages/extensions/feature/README.md)
adapter for [LaunchDarkly](https://launchdarkly.com/). It wraps
`@launchdarkly/node-server-sdk`.

```ts
import { Module, UseModule } from "@efkit/core";
import { UseFeatureFlags } from "@efkit/feature";
import { launchDarkly } from "@efkit/feature-launchdarkly";

@Module()
@UseFeatureFlags({ adapter: launchDarkly(sdkKey) })
@UseModule(PaymentModule)
class AppModule {}
```

## Options

`sdkKey` is the SDK key of the LaunchDarkly environment. `options` are the
client's own, such as `offline: true` or `sendEvents: false`. The third
parameter names the adapter's token for injection; one is generated when it is
omitted.

## Startup and shutdown

The provider creates the client when the application acquires it and waits
until LaunchDarkly is initialized, for at most the client's `timeout` in
seconds, five unless set. A client that is not ready by then fails startup and
is closed. The client is closed at shutdown.

## Evaluation

`evaluate(key, subject)` is `variation(key, context, null)`. The context is
keyed by `actor.id`, else by the event's `correlationid`, else by `anonymous`;
its attributes are the subject's, and `name` is the actor's `displayname`. An
unknown flag evaluates to `null`, which selects the feature's default.

## A local server

`ldcli dev-server start` runs the local server the LaunchDarkly CLI ships for
testing flags. Point `baseUri`, `streamUri` and `eventsUri` at it and pass its
project key as the SDK key:

```ts
launchDarkly(projectKey, { baseUri: url, streamUri: url, eventsUri: url });
```

## An existing client

`new LaunchDarklyAdapter(client)` adapts a client the application already
holds. Pass the instance to `UseFeatureFlags`.

See the [`@efkit/feature-launchdarkly` reference](/api/feature-launchdarkly/).
