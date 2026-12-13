# @efkit/feature-unleash

[![npm](https://img.shields.io/npm/v/@efkit/feature-unleash/alpha)](https://www.npmjs.com/package/@efkit/feature-unleash)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/feature-unleash)

`unleash(options, token?)` is the [feature flag](https://github.com/efkit-ts/efkit/blob/next/packages/extensions/feature/README.md)
adapter for [Unleash](https://www.getunleash.io/). It wraps `unleash-client`.

```ts
import { Module, UseModule } from "@efkit/core";
import { UseFeatureFlags } from "@efkit/feature";
import { unleash } from "@efkit/feature-unleash";

@Module()
@UseFeatureFlags({
  adapter: unleash({ url: "https://unleash.example.com/api/", token: apiToken }),
})
@UseModule(PaymentModule)
class AppModule {}
```

## Options

| Option                   | Effect                                                                        |
| ------------------------ | ----------------------------------------------------------------------------- |
| `url`                    | The Unleash API, such as `https://unleash.example.com/api/`.                  |
| `token`                  | The API token the client sends as its `Authorization` header.                 |
| `appName`                | The name Unleash knows the application by; `efkit` when omitted.              |
| The client's own options | Such as `instanceId`, `refreshInterval` in milliseconds, or `disableMetrics`. |

The second parameter names the adapter's token for injection; one is generated
when it is omitted.

## Startup and shutdown

The provider creates the client when the application acquires it and waits
until the client has read its toggles. A first read the server refuses, such as
a rejected token, fails startup and destroys the client. The client is
destroyed at shutdown. An error the client reports later is logged as a
warning.

## Evaluation

`evaluate(key, subject)` is `getVariant(key, context)`: the name of the variant
it selects, or, when it selects none, whether the toggle is enabled. `userId`
is `actor.id`, else the event's `correlationid`, else `anonymous`; the
attributes Unleash can constrain are the context's properties. A flag the
server does not know evaluates to `false`.

## An existing client

`new UnleashAdapter(client)` adapts a client the application already holds.
Pass the instance to `UseFeatureFlags`.

See the [`@efkit/feature-unleash` reference](/api/feature-unleash/).
