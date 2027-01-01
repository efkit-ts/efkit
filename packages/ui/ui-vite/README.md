# @efkit/vite

[![npm](https://img.shields.io/npm/v/@efkit/vite/alpha)](https://www.npmjs.com/package/@efkit/vite)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-vite)

`@efkit/vite` is the Vite plugin of an Efkit UI application. `vite` starts the
application and `vite build` builds it; no server script is needed.

```ts
import { ripple } from "@efkit/ui-platform-ripple/vite";
import { efkit } from "@efkit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [efkit({ renderer: ripple(), styles: ["src/styles.css"] })],
});
```

The renderer is the package that compiles the components: `ripple()` from
`@efkit/ui-platform-ripple/vite`, or `react()` from `@efkit/ui-platform-react/vite`.
It gives the plugin its compiler and the browser mount; the plugin itself names
no renderer.

`efkit()`:

- compiles the renderer's components and lowers Efkit's decorators;
- runs `src/main.ts` in development in a child process that loads its modules
  through Vite's server environment, with Vite serving the browser's modules,
  hot updates and assets, and forwarding every other request to the application.
  An edited component is replaced in the running application; any other change
  to a source file restarts it, reusing the modules Vite has already transformed.
  A burst of saves restarts it once, and when it fails to start, including a
  module that does not load, pages show that error and reload after the next
  save starts it;
- generates the browser entry that hydrates the root module's pages and
  `virtual:efkit/assets` (the built files for `UseHttp({ static })`, and the
  browser's script and stylesheets, which the server entry registers so that
  the platform writes their tags into each document's head);
- builds the browser bundle, then the server, with `vite build`; the browser build
  resolves the platform to its browser entries, removes the decorators of
  the server packages (`@efkit/http`, `@efkit/messaging`…) from your files, and removes
  the `handle()` of every class marked `@Page`, `@Layout`, `@Slot` or `@Action`, with the
  imports only it used, as the `efkit` field of each package's `package.json` says, so the
  server's wiring and the services a handler reads stay out.

Options (`renderer`, `main`, `app`, `appExport`, `client`, `serverOnly`, `browserSafe`, `devtools`, `styles`) and the document,
styles and build behavior are in the
[Vite and assets guide](https://github.com/efkit-ts/efkit/blob/next/apps/docs/src/content/docs/ui/vite.mdx).
With Ripple, an `env.d.ts` declares `.tsrx` imports and `virtual:efkit/assets`; with React, the
assets module. The guide shows both.
Vite runs on Node; the built server runs on Node or Bun.
