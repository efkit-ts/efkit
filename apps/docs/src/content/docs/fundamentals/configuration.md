---
title: Application configuration
description: Load application settings from the environment or a secret store, and read them from modules.
---

Application settings are one immutable snapshot: `{ app: { ... } }` for the host
and one value per module identity key. Supply them as the options of
`createApplication`, or have the root module load them with `@UseConfig`.

## Reading settings

- **`ApplicationConfig`** is an Effect `Context.Reference` carrying the complete
  settings. Omitted `createApplication` options inherit its ambient value.
- **`SettingsService`** (`ConfigService`) gives code in a module the host
  settings as `app`, the module's own registration options as `module`, and its
  own application settings through `hasModuleSetting(key)` and
  `getModuleSetting(key)`.
- **Module settings keys** come from `@Module({ namespace, name })`: the key is
  `@namespace/name`, and only the `efkit` namespace yields an unqualified key.
  A module reads only its own key; another module's key, or a module without an
  identity, throws a `TypeError`.

See [Configure an application](/guides/configuration/) for the settings shape and
how a module declares its key.

## Loading settings with `@UseConfig`

`@UseConfig` decorates the application root. An adapter loads raw values, an
optional schema validates them, and a `use` generator merges the settings it
derives over the options `createApplication` received. The merged result passes
the same validation as any settings, then becomes the snapshot every module
reads.

```ts
import { ApplicationConfig, Module, LoadedConfig, UseConfig, serviceKey } from "@efkit/core";
import { Schema } from "effect";

const Env = Schema.Struct({
  APP_ENV: Schema.String,
  APP_TZ: Schema.optional(Schema.String),
});

@Module()
@UseConfig({
  schema: Env,
  *use() {
    const config = yield* serviceKey(LoadedConfig);
    const app = yield* serviceKey(ApplicationConfig);

    return config.merge(app, (env: Schema.Schema.Type<typeof Env>) => ({
      app: { environment: env.APP_ENV, timezone: env.APP_TZ },
    }));
  },
})
class AppModule {}

createApplication(AppModule, { app: { name: "shop" } });
```

- **Adapter.** Omit `adapter` for the builtin `DotenvConfigAdapter`, or pass a
  `ConfigAdapter` class (the decorator registers it), an adapter definition
  `{ token, provider }`, or a token the root provides. `load()` returns the raw
  values as an Effect.
- **Schema.** `schema` decodes the loaded values before `use` runs; `LoadedConfig.values`
  holds the decoded result. Without a schema it holds the raw values.
- **Merge.** `createApplication` options are the defaults. `config.merge(app, map)`
  deep-merges what `map` returns over them: plain objects merge key by key,
  arrays and other values replace, and a key `map` omits or sets to `undefined`
  keeps its default. The merge helper is `deepMerge` from `@efkit/utils`.
- **Failure.** An adapter failure, a schema failure, an invalid merged value or
  an error in `use` fails startup before any module hook runs. Nothing falls
  back to empty settings.
- **Providers.** `use` may also read singleton providers the root declares; no
  module has started yet.
- **One per application.** The config declaration is root-only and unique: a
  second `@UseConfig`, or one on an imported module, is rejected before
  startup.

### The builtin adapter

`DotenvConfigAdapter` returns the process environment laid over a cascade of
dotenv files. With `NODE_ENV=production`, from highest to lowest priority:

1. the process environment
2. `.env.production.local`
3. `.env.local`
4. `.env.production`
5. `.env`

A key a higher source sets is never replaced by a lower one. Without `NODE_ENV`
only `.env.local` and `.env` are read. The files are read through the ambient
Effect `FileSystem`; when the host provides none, or a file is absent, that
source is skipped. A subclass names its own files, highest priority first:

```ts
import { DotenvConfigAdapter } from "@efkit/core";

class ProductionEnv extends DotenvConfigAdapter {
  override files() {
    return ["config/production.env", "config/base.env"];
  }
}
```

Provide a file system layer, such as Effect's Node file system, when starting
the application.

### A custom adapter

```ts
import { ConfigAdapter } from "@efkit/core";
import { Effect } from "effect";

declare function fetchSecrets(): Promise<Record<string, string>>;

class VaultAdapter extends ConfigAdapter {
  load() {
    return Effect.tryPromise(() => fetchSecrets());
  }
}
```

`ConfigAdapter` has one method, `load`, which returns the configuration
values as an Effect. Pass the class to `@UseConfig`, or provide it with
`UseLayer` and pass its token. See
[Write your extension](/extensions/write-your-extension/) for how a module
resolves an adapter.
