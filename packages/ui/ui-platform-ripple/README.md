# @efkit/ui-platform-ripple

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform-ripple/alpha)](https://www.npmjs.com/package/@efkit/ui-platform-ripple)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform-ripple)

`@efkit/ui-platform-ripple` is the Ripple runtime for Efkit UI. It renders
`.tsrx` components on the server, serves server actions, and hydrates pages in
the browser.

The application host supplies the runtime alongside its HTTP server:

```ts
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([NodeHttpServer.layer(createServer, { port: 3000 }), RippleUiPlatform.layer()]),
  ),
);
```

`@efkit/vite` builds and runs the application, and this package is its renderer:
`efkit({ renderer: ripple() })` in `vite.config.ts`, with `ripple` from
`@efkit/ui-platform-ripple/vite`, compiles the components, keeps `"use server"`
functions on the server, and generates the browser entry that runs
`RippleBrowser.mount` from `@efkit/ui-platform-ripple/client`. The action modules
are registered with `registerServerFunctions`, so the host passes no server
functions. The runnable
[UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui)
uses all of it.

Pages stream with `RippleUiPlatform.layer({ streaming: true })`: the shell goes
out first and a `@try` block still waiting follows when it settles.
`useEffectStream(work)` follows an Effect `Stream` in a component, such as one
a server action returns. The built server runs on Node or Bun.

The [Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui)
covers components, `useEffectQuery`, `useEffectCallback`, hydration, server
actions, and the limits of navigation.
