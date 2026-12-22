# Efkit UI example

Pages, layouts and slots as handlers, mounted by the modules that own them, rendered on the server with Ripple and hydrated in the browser.
Workspace builds require Node.js 24.11+ (24.x) or 26+ and pnpm 12.30.1.
The example's `tsconfig.json` selects Ripple's compiler and JSX types for the TSRX editor extension.

From the repository root:

```sh
pnpm install
pnpm example:ui
```

Then open <http://localhost:5173/>. For the production build, run `pnpm --filter @efkit/example-ui-ripple build` and `PORT=3000 pnpm --filter @efkit/example-ui-ripple start`.

| URL                     | What it shows                                                                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                     | The home page, inside the app shell and the `exact` hero layout that wraps this page alone, with a client-side button.                                                      |
| `/users`                | A section: a layout over `/users` with its own `handle()`, and a list page.                                                                                                 |
| `/users/2`              | The same page with an id: the list stays and a slot shows the detail over it, with the slot's own load and data. A button calls the `FindUser` action with `useDispatcher`. |
| `/users/99`             | An id nobody has: the slot's own load says so.                                                                                                                              |
| `/dashboard?range=week` | Stats loaded by the page's `handle()` in its module scope, and the request's query read as the Route's `search`.                                                            |
| `/counter`              | Buttons whose clicks call the `Bump` action, which changes a service on the server and answers the new count.                                                               |
| `/dialog`               | Buttons that ask `alert`, `confirm` and `prompt` of `@efkit/ui-ripple`; the root layout's `DialogHost` shows each one in a portal.                                          |

The footer on every page is a slot of the app layout: its `handle()` counts a visit in a service shared by every request, the server renders the count, and the component follows every later visit in any open page through the `Visits` action, whose handler returns the service's `Stream`.

## What to read

- `vite.config.ts` applies `@efkit/vite` and Tailwind; `src/assets/styles.css` is the global stylesheet; `src/assets` also holds the logo (`import Logo from "@assets/logo.svg"`, embedded), `base.css` (`import "@assets/base.css"`, written to the head) and an image (`import intro from "@assets/img/intro.png"`, a path to the copy in the build). `src/shared` holds what several modules use.
- `src/app.ts` imports the modules, declares the error pages and serves the built browser files. Each module mounts its own pages, layouts and slots with `@UseUi(prefix, { routes })`: a page's path is relative to the prefix (`/users` + `/:id` is `/users/:id`), and layouts are matched by path, with slots coming from their host.
- `src/modules/site/components/app-shell.tsrx` writes the document's `<head>`: the title and meta tags, which Ripple moves into the document's head after the browser's script and stylesheets, which Efkit puts first.
- `src/modules/site/components/theme.tsrx` exports a style composed by the home component,
  including a Tailwind `@apply` directive.
- `src/modules/users` has the layout, the pages and the slot page of one section, and the `FindUser` action (`actions/find-user.actions.ts` defines it, `actions/find-user.handler.actions.ts` runs it); the components beside them are the `.tsrx` files.
- `src/modules/counter` has the `Bump` action (`actions/bump.actions.ts` defines it, `actions/bump.handler.actions.ts` runs it) behind two buttons; the counter's page handler loads the current count as `data`.
- `src/modules/site/components/dialog.tsrx` asks the three dialogs of `useDialog()`; the root layout's `DialogHost`, from `@efkit/ui-ripple`, shows each one in a portal with the package's own dialog. The page renders no dialog on the server.
- `src/main.ts` is the server entry: the HTTP server and `RippleUiPlatform.layer()` are provided side by side, as the application's host. `vite` runs it through `@efkit/vite`.

Links navigate in the browser: the shared layouts stay mounted and the active link follows `useRouter()`.
