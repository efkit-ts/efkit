# @efkit/ui-platform-ripple

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform-ripple/alpha)](https://www.npmjs.com/package/@efkit/ui-platform-ripple)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform-ripple)

`@efkit/ui-platform-ripple` is the Ripple runtime for Efkit UI. It renders
`.tsrx` components on the server and provides the lower-level server-function
and browser-mounting APIs used by the proof of concept.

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

The runnable [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui)
uses Vite to compile Ripple components and Efkit's transform to lower
decorators. It is server-rendered and does not include a browser entry.

The [Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui)
covers components, `useEffectQuery`, `useEffectCallback`, server functions,
and what the browser proofs demonstrate.
