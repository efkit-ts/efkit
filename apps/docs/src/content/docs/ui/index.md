---
title: Efkit UI
description: Build server-rendered pages with Efkit modules and UI components.
---

Efkit UI is a way to build an application with pages, layouts, and slots.
You write components in a UI renderer and use Efkit modules to give them
routes, data, and access to services. Pages render on the server and
hydrate in the browser, and components call server code through server
actions. The same application can also serve HTTP APIs.

Efkit UI has three component runtimes, Ripple, React and Lit, on the same page,
layout, and slot model. The pages show Ripple code; where React or Lit differs,
a tab holds its code beside it. A React component is a `.tsx` file and a Lit
component a `.ts` file, so a React application imports it as `./home.tsx` where
a page's snippet shows `./home.tsrx`.

## Start here

1. [Get started](/ui/getting-started/): scaffold an application, or build one
   by hand, and run the complete example.
2. [Run and build with Vite](/ui/vite/), and add styles such as Tailwind.
3. [Build pages and layouts](/ui/pages-and-layouts/), and compose a
   path-based detail view with [slots](/ui/slots/).
4. [Load data and use services](/ui/data-and-services/) on the server.
5. [Write components](/ui/components/) that show server data and call server actions.
6. Learn [hydration and server actions](/ui/server-and-browser/) and the
   current limits of navigation.
7. Build a [form](/ui/forms/) on Effect Schema with JSON Pointer fields,
   arrays, async checks and Effect parsing.
8. Ask the user with a [dialog](/ui/dialog/): `alert`, `confirm` and `prompt`
   that every runtime shares.
9. Sign in with [browser OIDC auth](/ui/oidc-client/): discovery or supplied
   metadata, a reactive auth store and token-free state.
10. Call an API with the [HTTP client](/ui/http/): typed requests, raw
    responses, parsers and generic header providers.
11. Subscribe to [WebSocket](/ui/ws/) events from `messaging-ws` through channels, with
    automatic reconnection, heartbeat and network-aware lifecycle.
12. Listen for [server-sent events](/ui/sse/) with native browser `EventSource` and channels.
13. Send typed [channel](/ui/channel/) events between components and across tabs.
14. See [how it works](/ui/how-it-works/), follow the [recipes](/ui/recipes/),
    and find a message in [troubleshooting](/ui/troubleshooting/).

The [CLI tutorials](/get-started/installation/) offer Node and Bun examples
where the runtime changes the code. Your selection is remembered across pages.

## The model

| Concept    | Responsibility                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Page       | A component and a route. A request to that route renders the page.                                                           |
| Layout     | A component that wraps pages below a static path prefix.                                                                     |
| Slot       | A component hosted by a page or layout, with its own optional server-side `handle()`.                                        |
| UI runtime | Turns the page, its layouts, and its slots into rendered output.                                                             |
| Dialog     | `alert`, `confirm` and `prompt` shared by every runtime, drawn by the runtime's package or by the application.               |
| Auth       | A browser OIDC service with discovery or supplied metadata, token-free store state and runtime `useAuth` hooks.              |
| HTTP       | A typed and raw browser HTTP service over Effect HttpClient with a hidden EventBus lifecycle.                                |
| WebSocket  | A browser WebSocket service for messaging-ws CloudEvents with exact-name channel subscriptions, heartbeat and runtime hooks. |
| Channel    | A browser-only typed event channel between components and across tabs, with named and wildcard hooks.                        |

Pages, layouts and slots are plain handler classes. A module mounts them with
`@UseUi(prefix, { routes })`, which serves its pages under `prefix`; their paths
determine which layouts wrap a page. Slots belong to their host rather than
having routes of their own. An optional `handle()` on each handler supplies data
for its component, and a handler reads the services of the module that mounts it.

For example, `/users` can show a list, while `/users/2` renders the same
page with the user's page in its `details` slot. A root layout supplies a shared shell, and a
`/users` layout supplies a section shell. The page and layouts can each read
services visible to the module that mounts them.

## Try the example

From an Efkit checkout:

```sh
pnpm install
pnpm example:ui-ripple         # or pnpm example:ui-react: the same application with React
```

Open [http://localhost:5173/](http://localhost:5173/) after the application
starts. Try `/users`, `/users/2`, `/users/99`, `/dashboard?range=week`,
`/counter` and `/dialog`.

The example server-renders HTML and hydrates it in the browser. Its links
navigate in the browser; see [Server and browser](/ui/server-and-browser/)
for what navigation covers.

Efkit UI builds on the same module and service rules as the rest of Efkit.
For those foundations, see [Modules and providers](/fundamentals/modules/)
and [Dependency injection and layers](/guides/dependency-injection/).
