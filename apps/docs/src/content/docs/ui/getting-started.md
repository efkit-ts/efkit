---
title: Get started
description: Run a first Efkit UI page and explore the example application.
---

This guide starts an Efkit UI application with one server-rendered page. It
uses Ripple, the currently supported renderer.

## Try the complete example

The [UI example](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui)
has a home page, layouts, a list and detail slot, and a dashboard. From the
repository root:

```sh
pnpm install
pnpm example:ui
```

Open [http://127.0.0.1:3000/](http://127.0.0.1:3000/). The example uses
Node.js; `PORT=3131 pnpm example:ui` changes its port.

| URL                     | What to look for                                       |
| ----------------------- | ------------------------------------------------------ |
| `/`                     | An application shell and a home-only layout.           |
| `/users`                | A user list inside a section layout.                   |
| `/users/2`              | The same list with a detail slot.                      |
| `/users/99`             | A detail slot that reports an unknown user.            |
| `/dashboard?range=week` | A component query and the page's query-string context. |

The footer is a slot of the root layout. Its visit counter comes from a
service shared across requests. Links reload the page because this example
does not install a browser entry.

## Create a small application

Use Node.js 24.11 or later in the 24.x line, or Node.js 26 or later, and pnpm
12.23.0. This setup uses the alpha packages and the Ripple versions tested by
the proof of concept:

```sh
mkdir my-efkit-ui
cd my-efkit-ui
pnpm init
pnpm add @efkit/app@alpha @efkit/core@alpha @efkit/events@alpha @efkit/http@alpha \
  @efkit/ui-platform@alpha @efkit/ui-platform-ripple@alpha \
  @effect/platform-node@4.2.0 effect@4.2.0 ripple@0.6.1
pnpm add -D @efkit/compiler@alpha @efkit/config@alpha \
  @ripple-ts/vite-plugin@0.6.1 vite@8.3.8
```

Keep the `@efkit/*` packages on the same release. The application uses
standard decorators and Efkit's compiler transform. The Vite loader in this
guide runs on Node; the UI proof does not yet establish a Bun build and
browser pipeline.

In `package.json`, set `"type": "module"` and add a start script:

```json
{
  "type": "module",
  "scripts": {
    "start": "node serve.mjs"
  }
}
```

Add these fields to the package manifest that `pnpm init` created; retain its
dependencies and other fields. Create `tsconfig.json`:

```json
{
  "extends": "@efkit/config/ts-config.app.json",
  "include": ["src/**/*.ts"]
}
```

### Write a component

Create `src/tsrx.d.ts` so TypeScript can import component files:

```ts
declare module "*.tsrx";
```

Create `src/home.tsrx`:

```ts
export function Home() @{
  <main>
    <h1>Hello from Efkit UI</h1>
    <p>Your first page is running.</p>
  </main>
}
```

Ripple uses `.tsrx` files and the `@{ ... }` component body. Component markup
has one root; use a fragment (`<>...</>`) when the output needs multiple
siblings.

### Register the page

Create `src/app.ts`:

```ts
import { Module } from "@efkit/core";
import { Page, UseUi } from "@efkit/ui-platform";
import { Home } from "./home.tsrx";

@Page(Home, "/")
class HomePage {}

@Module()
@UseUi({ routes: [HomePage] })
export class AppModule {}
```

`@Page` associates the component with an absolute route. `@UseUi` registers
the page with the application; there is no separate per-page HTTP
registration. List layouts here too when you add them.

### Start the host

Create `src/main.ts`:

```ts
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

const port = Number(process.env.PORT ?? 3000);

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([NodeHttpServer.layer(createServer, { port }), RippleUiPlatform.layer()]),
  ),
);
```

The host provides both the HTTP server and the component runtime. Efkit UI
does not choose a server for the application.

### Compile and run

The Ripple proof uses Vite as a server-side module loader. Create `serve.mjs`:

```js
import { tsrsTransform } from "@efkit/compiler";
import { ripple } from "@ripple-ts/vite-plugin";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  appType: "custom",
  logLevel: "warn",
  server: { middlewareMode: true },
  ssr: { noExternal: [/^@efkit\//] },
  plugins: [...ripple({ excludeRippleExternalModules: true, ssr: true }), tsrsTransform()],
});

await vite.ssrLoadModule("/src/main.ts");
```

Ripple's plugin compiles `.tsrx`; `tsrsTransform()` handles Efkit's
decorators and service-key reads. Vite loads the application but does not
open an HTTP listener here: `NodeHttpServer` does that.

```sh
pnpm start
```

Open [http://localhost:3000/](http://localhost:3000/). You should see
“Hello from Efkit UI”. Stop the host with Ctrl+C.

This is a server-rendered starting point, not a client bundle or a production
build recipe. Continue with [pages and layouts](/ui/pages-and-layouts/).
