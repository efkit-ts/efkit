# @efkit/ui-platform-ripple

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform-ripple/alpha)](https://www.npmjs.com/package/@efkit/ui-platform-ripple)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform-ripple)

`@efkit/ui-platform-ripple` is the Ripple runtime for Efkit UI. It renders
`.tsrx` components on the server and hydrates pages in the browser; a component
calls the dispatcher with `useDispatcher(Action)`, which returns a function
`(action) => Promise<result>` to use in event handlers or effects; the Vite plugin
compiles it into a server function that dispatches the action, and the browser gets a
request to it. The server data of a
component is the result of its page, layout or slot handler's `handle()`, passed as `data`.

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
`@efkit/ui-platform-ripple/vite`, compiles the components and generates the browser entry that runs
`RippleBrowser.mount` from `@efkit/ui-platform-ripple/hydration`. The runnable
[UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-ripple)
uses all of it.

Pages stream with `RippleUiPlatform.layer({ streaming: true })`: the shell is
written as soon as it is ready. The built server runs on Node or Bun.
`RippleUiPlatform.layer({ lang: "en" })` writes the document's language as `<html lang>`.

`useDispatcher`, `useServerAction` and `useEffectCallback` come from
`@efkit/ui-platform-ripple/hydration`; `useEffectCallback` runs a generator, Effect or
async function locally in the page environment without a server roundtrip.

The [Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui)
covers components, hydration, server actions, and the limits of navigation.
