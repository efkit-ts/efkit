# Efkit UI example

Pages, layouts and slots as modules, rendered on the server with Ripple.
Workspace builds require Node.js 24.11+ (24.x) or 26+ and pnpm 12.23.0.

From the repository root:

```sh
pnpm install
pnpm example:ui
```

Then open <http://127.0.0.1:3000/> (`PORT` changes the port):

| URL                     | What it shows                                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `/`                     | The home page, inside the app shell and the `exact` hero layout that wraps this page alone.                          |
| `/users`                | A section: a layout over `/users` with its own `load()`, and a list page.                                            |
| `/users/2`              | The same page with an id: the list stays and a slot shows the detail over it, with the slot's own `load()` and data. |
| `/users/99`             | An id nobody has: the slot's own load says so.                                                                       |
| `/dashboard?range=week` | An Effect query run in the page's module scope, and the request's query read as `context`.                           |

The footer on every page is a slot of the app layout: a visit counter owned by its own module, one service shared by every request.

## What to read

- `src/app.ts` lists the routes flat: pages and layouts matched by path, with slots coming from their host.
- `src/modules/users/presentation` has the layout, the page and the slot of one section; the components beside them are the `.tsrx` files.
- `src/main.ts` is the server entry: the HTTP server and `RippleUiPlatform.layer()` are provided side by side, as the application's host.
- `serve.mjs` runs `src/main.ts` through Vite's module loader, which compiles `.tsrx` with Ripple and lowers the decorators with tsrs.

The pages are server-rendered: this example loads no browser script, so links are full page loads. Hydration, client navigation and the typed router come with the Vite plugin the UI plan describes.
