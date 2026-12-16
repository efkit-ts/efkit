---
title: How it works
description: What runs where, from a request to a hydrated page, in development and in production.
---

This page follows one page from a request to a working page in the browser, and
shows what `vite` and `vite build` do differently.

## What runs where

| Piece                                         | Server | Browser |
| --------------------------------------------- | :----: | :-----: |
| `load()` of pages, layouts and slots          |  yes   |   no    |
| Components                                    |  yes   |   yes   |
| `useEffectCallback` and `useEffectQuery` work |  yes   |   yes   |
| Services a module provides                    |  yes   | bundled |
| The body of a `"use server"` function         |  yes   |   no    |
| `src/main.ts`, the HTTP server, `@UseHttp`    |  yes   |   no    |

The server runs the whole application. The browser runs the components of the
page it shows, with the [Layer you give the browser host](/ui/server-and-browser/#hydration).
The browser bundle contains the modules the root module imports, without the
decorators of the HTTP and event packages
(see [what the browser receives](/ui/vite/#what-the-browser-receives)). Only
`"use server"` modules are replaced by calls, so keep server-only code there.
A component's query runs in the browser's Layer on a client navigation, so it
reaches a module's service through a server action.

## One request

1. The browser requests `/users/2`. The application's HTTP router matches the
   page's route.
2. Efkit finds the page's module and the layouts whose path prefixes the
   request's, outermost first.
3. Each layout's `load()` runs, then the page's, then the slots', each through
   its own module, so each reads only the services its module can see.
4. The Ripple runtime renders the layouts around the page. A layout's
   `<head>` lands in the document's head; the rest lands in the root element.
5. Efkit writes the document: the head, a JSON payload with the route,
   parameters, loaded data and context, and the root element holding the markup.
6. The browser shows the markup, then loads the script from the layout's
   `head` tags.
7. The script runs `RippleBrowser.mount`: it reads the payload, rebuilds the
   page's components for the browser, and hydrates the root element. Event
   handlers work from here on.
8. A click on a button that calls a [server action](/ui/server-and-browser/#server-actions)
   posts to the platform's route with the page's path. The server runs the
   function in that page's module scope and returns the result.

## In development

```text
browser ──► Vite dev server (5173) ──► modules, assets, hot updates
                    │
                    └── everything else ──► child process: src/main.ts
                                             (HTTP server on a free PORT)
```

- Vite serves what the browser loads: your components, styles and the
  generated entry. A change to a `.tsrx` file or a stylesheet updates the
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

| Module                  | Used by                  | Contents                                           |
| ----------------------- | ------------------------ | -------------------------------------------------- |
| `virtual:efkit/assets`  | your layout and `app.ts` | `head` (asset tags) and `files` (the built folder) |
| `virtual:efkit/client`  | the browser              | The entry that mounts the root module              |
| `virtual:efkit/actions` | the server entry         | Every action module and `module server` function   |
