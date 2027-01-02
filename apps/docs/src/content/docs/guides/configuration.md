---
title: Configure an application
description: Supply host and module settings.
---

Pass settings as the second argument to `createApplication`. Host settings
live under `app`. Module settings use keys declared in
`ApplicationModuleSettings`.

## Application settings shape

This example shows the built-in host fields and the settings contributed by
`@efkit/events` and `@efkit/http`. Every field shown is optional:

```ts
import type { ApplicationSettings } from "@efkit/core";
import type {} from "@efkit/events";
import type {} from "@efkit/http";
import { createApplication } from "@efkit/app";
import { AppModule } from "./app.js";

const settings = {
  app: {
    name: "greetings",
    environment: "production",
    timezone: "Asia/Bangkok",
    locale: "en-US",
    logger: { level: "Info", format: "json" },
    cli: { enable: false },
    shutdown: { timeout: "10 seconds" },
  },
  events: { timeout: "30 seconds", middleware: [] },
  http: { headers: { "x-content-type-options": "nosniff" } },
} satisfies ApplicationSettings;

const program = createApplication(AppModule, settings);
```

| Setting                | Meaning                                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `app.name`             | Application name. Messaging and WebSocket events carry the prefix `com.<name>` (`com.efkit` when the name is unset or unusable). |
| `app.environment`      | Environment label.                                                                                                               |
| `app.timezone`         | Default named IANA time zone for task schedules that do not specify one.                                                         |
| `app.locale`           | Language or language-region tag, such as `en`, `en-US`, or `es-419`.                                                             |
| `app.logger.level`     | Effect log threshold: `All`, `Fatal`, `Error`, `Warn`, `Info`, `Debug`, `Trace`, or `None`.                                      |
| `app.logger.format`    | Effect console logger format: `pretty`, `json`, or `logfmt`.                                                                     |
| `app.cli.enable`       | Command-only mode; serving work started through `BackgroundWork` does not start.                                                 |
| `app.shutdown.timeout` | Duration budget for stop and drain hooks; disposal still runs.                                                                   |
| `events.timeout`       | Default event execution budget, as an Effect duration input.                                                                     |
| `events.middleware`    | Application-wide middleware classes or registrations.                                                                            |
| `http.headers`         | Headers added to every HTTP response that does not already set them.                                                             |

`app.cli` and `app.shutdown` are contributed by `@efkit/app`; `events` is
contributed by `@efkit/events` and `http` by `@efkit/http`. Importing a package makes its declarations
available to TypeScript. Installing a settings type does not register that
capability: the application must still register the module or shorthand it uses.
For logger adapters and configuration, see [logging](/capabilities/observability/#logging);
for middleware, see [events and middleware](/fundamentals/events/); for
response headers, see [HTTP](/capabilities/http/#response-headers).

Application modules add their own keys beside `app`, `events` and `http`, as shown
below. Module options passed to `UseModule` are separate from this settings
object.

## Declare your module's settings

In the module's file, give it a `namespace` and `name` in `@Module`. The
settings key is `@<namespace>/<name>`. Add that key to
`ApplicationModuleSettings` using a TypeScript module augmentation:

```ts title="src/modules/greeting/greeting.module.ts"
import { Module, type ModuleContext } from "@efkit/core";

interface GreetingSettings {
  readonly prefix?: string;
  readonly suffix?: string;
  readonly recipient?: string;
}

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@app/greeting": GreetingSettings;
  }
}

@Module({ namespace: "app", name: "greeting" })
export class GreetingModule {
  onStartupStart(module: ModuleContext) {
    if (!module.hasModuleSetting("@app/greeting")) {
      return;
    }
    const {
      prefix = "Hello",
      suffix = "!",
      recipient = "world",
    } = module.getModuleSetting("@app/greeting");
    module.logger.info(`${prefix}, ${recipient}${suffix}`);
  }
}
```

Import `GreetingModule` in `src/app.ts` and register it with
`@UseModule(GreetingModule)`. The import also makes the augmentation available
to TypeScript. Pass the values when creating the application:

```ts title="src/main.ts"
import { createApplication } from "@efkit/app";
import { AppModule } from "./app.js";

const program = createApplication(AppModule, {
  app: { name: "greetings", logger: { level: "Info" } },
  "@app/greeting": { prefix: "Hello", suffix: "!", recipient: "Ada" },
});
```

The declaration checks the shape at compile time; it does not validate runtime
input or grant access to the value. `GreetingModule` owns `@app/greeting`.
The same `module.getModuleSetting("@app/greeting")` call in `AppModule` would
type-check but throw at runtime, even though `AppModule` imports `GreetingModule`.
The same readers are available via `SettingsService` in providers.
[Provider visibility](/fundamentals/modules/#visibility) is separate.

See the
[CLI example's greeting module](https://github.com/efkit-ts/efkit/blob/main/examples/example-cli/src/modules/greeting/greeting.module.ts)
for a complete example.

## Use a package's settings declaration

If the package already declares its settings, import the package instead of
declaring the key again. An existing import such as `UseEvents` from
`@efkit/events` loads its declaration. If you only need the settings type,
use a type-only import:

```ts
import type { ApplicationSettings } from "@efkit/core";
import type {} from "@efkit/events";

const settings = {
  events: { timeout: "30 seconds" },
} satisfies ApplicationSettings;
```

The type-only import adds the `events` key to TypeScript's checks without
registering the capability. Pass `settings` to `createApplication` in an app
that uses the events capability.

## How settings are applied

Module registration options passed through `@UseModule` are separate from
application settings. Modules may accept an options value or a generator
that reads visible services.

Omitting the settings argument inherits the ambient `ApplicationConfig`.
Supplying an object, including `{}`, replaces that snapshot rather than merging
with it. Plain objects and arrays are snapshotted and frozen before execution.

To load settings from the environment or a secret store, declare `@UseConfig` on
the root module; it merges the loaded values over these settings. See
[Application configuration](/fundamentals/configuration/).

See the [`ApplicationSettings` reference](/api/core/type-aliases/applicationsettings/)
and the [`ConfigService` reference](/api/core/classes/configservice/).
`SettingsService` is the preferred name of the same class.
