# Efkit UI example

Pages, layouts and slots as modules, rendered on the server with Ripple and hydrated in the browser.
Workspace builds require Node.js 24.11+ (24.x) or 26+ and pnpm 12.23.0.
The example's `tsconfig.json` selects Ripple's compiler and JSX types for the TSRX editor extension.

From the repository root:

```sh
pnpm install
pnpm example:ui
```

Then open <http://localhost:5173/>. For the production build, run `pnpm --filter @efkit/example-ui build` and `PORT=3000 pnpm --filter @efkit/example-ui start`.

| URL                     | What it shows                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `/`                     | The home page, inside the app shell and the `exact` hero layout that wraps this page alone, with a client-side button. |
| `/users`                | A section: a layout over `/users` with its own `load()`, and a list page.                                              |
| `/users/2`              | The same page with an id: the list stays and a slot shows the detail over it, with the slot's own load and data.       |
| `/users/99`             | An id nobody has: the slot's own load says so.                                                                         |
| `/dashboard?range=week` | An Effect query run in the page's module scope, and the request's query read as `context`.                             |
| `/counter`              | A button whose click is a `"use server"` action changing a service on the server.                                      |

The footer on every page is a slot of the app layout: a visit counter owned by its own module, one service shared by every request.

## What to read

- `vite.config.ts` applies `@efkit/vite` and Tailwind; `src/assets/styles.css` is the global stylesheet; `src/assets` also holds the logo (`import Logo from "@assets/logo.svg"`, embedded), `base.css` (`import "@assets/base.css"`, written to the head) and an image (`import intro from "@assets/img/intro.png"`, a path to the copy in the build). `src/shared` holds what several modules use.
- `src/app.ts` lists the routes flat: pages and layouts matched by path, with slots coming from their host. It also serves the built browser files.
- `src/modules/site/components/app-shell.tsrx` writes the document's `<head>`, with the generated asset tags.
- `src/modules/site/components/theme.tsrx` exports a style composed by the home component,
  including a Tailwind `@apply` directive.
- `src/modules/users` has the layout, the page and the slot of one section; the components beside them are the `.tsrx` files.
- `src/modules/counter` has a server action (`actions/bump.actions.ts`) behind a button.
- `src/main.ts` is the server entry: the HTTP server and `RippleUiPlatform.layer()` are provided side by side, as the application's host. `vite` runs it through `@efkit/vite`.

Links navigate in the browser: the shared layouts stay mounted and the active link follows `useRouter()`.
