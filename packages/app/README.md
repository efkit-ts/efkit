# @effex/app

Application hosting on top of core's module mechanisms.

```ts
import { createApplication } from "@effex/app";
import { ApplicationModule } from "./app.js";

const app = createApplication(ApplicationModule, {
  config: { environment: "development" },
});
await app.start();
try {
  // Use application services.
} finally {
  await app.shutdown();
}
```

`createApplication`, `bootstrap`, application state/options and startup/shutdown
policy are provided by this package. `@effex/app/effect` exports the scoped `application` helper for
Effect CLI or other Effect hosts.

Ownership, package boundaries and lifecycle maintenance rules are in
[AGENTS.md](./AGENTS.md), inheriting the [shared package guidelines](../AGENTS.md).

Each application provides an injectable `MetadataRegistry`, isolated from other
applications at the registry-map level. Its module composition uses a snapshot;
later registry writes do not reconfigure the running application.

Options are restricted to app-level `config` and typed `module` settings for the
selected root module's `static configure`. Imports belong in `@UseModule`.

Migration: import host functions and `Application` / `ApplicationOptions` /
`ApplicationState` from `@effex/app`, and native host acquisition from
`@effex/app/effect`, rather than the old core entrypoints.
