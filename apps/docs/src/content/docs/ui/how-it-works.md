---
title: How it works
description: What runs where, from a request to a hydrated page, in development and in production.
---

This page follows one page from a request to a working page in the browser, and
shows what `vite` and `vite build` do differently.

## What runs where

| Piece                                                | Server | Browser |
| ---------------------------------------------------- | :----: | :-----: |
| `handle()` of pages, layouts, slots and actions      |  yes   |   no    |
| Services a module provides, read by those `handle()` |  yes   |   no    |
| Components                                           |  yes   |   yes   |
| The request `useDispatcher` compiles to              |   no   |   yes   |
| `src/main.ts`, the HTTP server, the dispatcher       |  yes   |   no    |
| The server function that dispatches an action        |  yes   |   no    |

The server runs the whole application. The browser runs the components of the
page it shows, with the [Layer you give the browser host](/ui/server-and-browser/#hydration).
The browser bundle contains the modules the root module imports, but not the
`handle()` of a class marked `@Page`, `@Layout`, `@Slot` or `@Action`, the imports
only those bodies used, or the decorators of the HTTP and event packages
(see [what the browser receives](/ui/vite/#what-the-browser-receives)). A
component shows the `data` its handler loaded, and reaches the server only
through a [server action](/ui/server-and-browser/#server-actions): a handler
marked `@Action`, the dispatcher's decorator from `@efkit/events`, which
`@efkit/ui-platform` re-exports.

## One request

1. The browser requests `/users/2`. The application's HTTP router matches the
   page's route, which is its module's `@UseUi` prefix followed by the page's path.
2. Efkit finds the page's handler and the layouts whose path prefixes the
   request's, outermost first.
3. Each layout's `handle()` runs, then the page's, then the slots', each as an
   event of the module that mounts it, so each reads only the services that
   module can see.
4. The runtime renders the layouts around the page. The head's tags land in
   the document's head; the rest lands in the root element.
5. Efkit writes the document: the tags that load the browser's script and
   stylesheets, the head the layouts wrote, a JSON payload with the route,
   parameters, loaded data and context, and the root element holding the markup.
6. The browser shows the markup, then runs the script in the document's head.
7. The script runs the browser host, `RippleBrowser.mount`, `ReactBrowser.mount`
   or `LitBrowser.mount`: it reads the payload, builds the page's components
   for the browser, and hydrates. Event handlers work from here on.
8. A click on a button that calls a [server action](/ui/server-and-browser/#server-actions)
   (`useDispatcher`) sends the renderer's server-function request to
   `/_$_efkit_ui_$_/actions/<hash>`, tagged with the page. The server function,
   which stayed on the server, manually dispatches the action through the
   dispatcher (an action is an event; see
   [manual dispatch](/fundamentals/events/#manual-dispatch)): the action's Schema
   decodes the input, the handler runs as an event of the module that lists it, and
   its value is the answer.

## In development

```text
browser ──► Vite dev server (5173) ──► modules, assets, hot updates
                    │
                    └── everything else ──► child process: src/main.ts
                                             (HTTP server on a free PORT)
```

- Vite serves what the browser loads: your components, styles and the
  generated entry. A change to a component file or a stylesheet updates the
  page in place.
- Pages, your HTTP routes and server actions go to the child process. A
  change to a source file restarts it.
- The Efkit application is the same code that runs in production; only its
  listener's port differs.

## In production

```text
vite build ──► dist/client   browser bundle, hashed assets, manifest
           └─► dist/server   main.js, with the manifest's file names inside

node or bun dist/server/main.js ──► one process: pages, API, static files
```

The application serves its own static files through `UseHttp({ static })`,
after its routes. There is no second server and no hot-update code.

## Generated modules

The plugin generates these; you import only the first.

| Module                  | Used by                            | Contents                                                                                                                                        |
| ----------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `virtual:efkit/assets`  | your `app.ts` and the server entry | `files` (the built folder); the server entry also reads the browser's script and stylesheets, whose tags the platform writes into each document |
| `virtual:efkit/client`  | the browser                        | The entry that mounts the root module                                                                                                           |
| `virtual:efkit/actions` | the server entry                   | The server functions the components compiled to                                                                                                 |
