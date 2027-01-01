# @efkit/ui-platform-react

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform-react/alpha)](https://www.npmjs.com/package/@efkit/ui-platform-react)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform-react)

`@efkit/ui-platform-react` is the React runtime for Efkit UI. It renders `.tsx` components on
the server with `react-dom/server` and hydrates the document in the browser; a component calls
the dispatcher with `useDispatcher(Action)`, which returns a function `(action) => Promise<result>`
to use in an event handler or an effect. The Vite plugin compiles the call into a server function
that dispatches the action, and the browser gets a request to it. The server data of a component is
the result of its page, layout or slot handler's `handle()`, passed as `data`.

The application host supplies the runtime alongside its HTTP server:

```ts
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { ReactUiPlatform } from "@efkit/ui-platform-react";
import { Effect } from "effect";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([NodeHttpServer.layer(createServer, { port: 3000 }), ReactUiPlatform.layer()]),
  ),
);
```

`@efkit/vite` builds and runs the application, and this package is its renderer:
`efkit({ renderer: react() })` in `vite.config.ts`, with `react` from
`@efkit/ui-platform-react/vite`, compiles the components and generates the browser entry that runs
`ReactBrowser.mount` from `@efkit/ui-platform-react/hydration`. Components written in another syntax
use `react({ extension, plugin })`, such as `react({ extension: "tsrx", plugin: tsrxReact() })` with
`tsrxReact` from `@tsrx/vite-plugin-react`: the plugin compiles the files to React JavaScript
before the hooks compile and Fast Refresh registers them. The runnable
[UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-react)
uses all of it.

Everything server-side is the same as with Ripple: the decorators (`@Page`, `@Layout`, `@Slot`,
`@Action`, `@UseUi`, `@ErrorPage`), the module graph, `handle()`, the props and
`routes.gen.ts`. Only the client code differs:

- Components are React components in `.tsx`. Their props types (`PageProps`, `LayoutProps`,
  `SlotProps`, `PageRouteProps`, `ErrorPageProps`) come from this package, where `children` and
  `slots.x` are React nodes. A slot page's node keeps its last page after the slot closes, so a
  host that keeps the node in place can animate it out.
- `useRouter` and `href` come from `@efkit/ui-platform-react/router`; the call hooks
  `useDispatcher`, `useServerAction` and `useEffectCallback` from `@efkit/ui-platform-react/hydration`.
  `useEffectCallback` runs a generator, Effect or async function locally in the page environment
  without a server roundtrip.
- React renders the document, so a page's `<title>`, `<meta>` and `<link>` are hoisted into
  `<head>`, where the platform puts the browser's script and stylesheets after them; a layout
  writes only its own head markup.
- `ReactUiPlatform.layer({ lang: "en" })` writes the document's language as `<html lang>`; the
  browser keeps it when it hydrates.
- A page streams with `ReactUiPlatform.layer({ streaming: true })`: the shell goes out as soon as
  it is ready, and a Suspense boundary follows when it settles. Data that must be in the server's
  HTML belongs in `handle()`; a component that suspends during the server render suspends again
  when the browser hydrates it.
- A handler that returns an Effect `Stream` is answered as an `AsyncIterable`: follow it with
  `for await` in an effect, and abort the call through its `signal` when the component unmounts.

The built server runs on Node or Bun. The
[Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui)
covers pages, layouts, slots and server actions, with React code in a tab where
it differs from Ripple's.
