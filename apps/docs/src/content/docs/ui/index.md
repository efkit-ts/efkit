---
title: Efkit UI
description: Build server-rendered pages with Efkit modules and UI components.
---

Efkit UI is a way to build an application with pages, layouts, and slots.
You write components in a UI renderer and use Efkit modules to give them
routes, data, and access to services. The same application can also serve
HTTP APIs.

The current UI packages are a **proof of concept**. Ripple is the supported
component runtime; the page, layout, and slot model is renderer-independent.

## Start here

1. [Get started](/ui/getting-started/) with a small page and run the complete
   example application.
2. [Build pages and layouts](/ui/pages-and-layouts/), and compose a
   path-based detail view with [slots](/ui/slots/).
3. [Load data and use services](/ui/data-and-services/) on the server.
4. [Write components](/ui/components/) and use Ripple's Effect hooks.
5. Explore [server functions and browser mounting](/ui/server-and-browser/)
   and their current boundaries.

The [CLI tutorials](/get-started/installation/) offer Node and Bun examples
where the runtime changes the code. Your selection is remembered across pages.

## The model

| Concept    | Responsibility                                                                  |
| ---------- | ------------------------------------------------------------------------------- |
| Page       | A component and a route. A request to that route renders the page.              |
| Layout     | A component that wraps pages below a static path prefix.                        |
| Slot       | A component hosted by a page or layout, with its own optional server-side load. |
| UI runtime | Turns the page, its layouts, and its slots into rendered output.                |

Routing is flat: `@UseUi` lists page and layout modules; their paths determine
which layouts wrap a page. Slots belong to their host rather than having
routes of their own. An optional `load()` on each module supplies data for
its component.

For example, `/users` can show a list, while `/users/2` renders the same
page with a detail slot. A root layout supplies a shared shell, and a
`/users` layout supplies a section shell. The page and layouts can each read
services visible to their own modules.

## Try the example

From an Efkit checkout:

```sh
pnpm install
pnpm example:ui
```

Open [http://127.0.0.1:3000/](http://127.0.0.1:3000/) after the application
starts. Try `/users`, `/users/2`, `/users/99`, and
`/dashboard?range=week`. Set `PORT` to choose another port.

The example server-renders HTML. Its links perform full page loads: the
example does not ship a browser entry. See
[Server and browser](/ui/server-and-browser/) for what the lower-level
hydration and navigation proofs cover.

Efkit UI builds on the same module and service rules as the rest of Efkit.
For those foundations, see [Modules and providers](/fundamentals/modules/)
and [Dependency injection and layers](/guides/dependency-injection/).
