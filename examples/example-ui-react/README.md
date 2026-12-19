# Efkit UI example, on React

The [UI example](../example-ui-ripple) with React components: the same pages, layouts, slots, actions and
modules, rendered on the server with React and hydrated in the browser. Only the client code
differs from the Ripple example: the components are `.tsx` files, and the call hooks come from
`@efkit/ui-platform-react/hydration`.

Workspace builds require Node.js 24.11+ (24.x) or 26+ and pnpm 12.23.0.

From the repository root:

```sh
pnpm install
pnpm build
pnpm --filter @efkit/example-ui-react dev
```

Then open <http://localhost:5173/>. For the production build, run `pnpm --filter @efkit/example-ui-react build`
and `PORT=3000 pnpm --filter @efkit/example-ui-react start`.

| URL                     | What it shows                                                                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                     | The home page, inside the app shell and the `exact` hero layout that wraps this page alone, with a client-side button.                                                      |
| `/users`                | A section: a layout over `/users` with its own `handle()`, and a list page.                                                                                                 |
| `/users/2`              | The same page with an id: the list stays and a slot shows the detail over it, with the slot's own load and data. A button calls the `FindUser` action with `useDispatcher`. |
| `/users/99`             | An id nobody has: the slot's own load says so.                                                                                                                              |
| `/dashboard?range=week` | Stats loaded by the page's `handle()` in its module scope, and the request's query read as the Route's `search`.                                                            |
| `/counter`              | Buttons whose clicks call the `Bump` action, which changes a service on the server and answers the new count.                                                               |
| `/dialog`               | Buttons that ask `alert`, `confirm` and `prompt` of `@efkit/ui-react`; the root layout's `DialogHost` shows each one in a portal.                                           |

## What to read

- `vite.config.ts` applies `@efkit/vite` with `react()` and Tailwind; `src/main.ts` provides
  `ReactUiPlatform.layer({ streaming: true })` beside the HTTP server, the only line that differs
  from the Ripple example's entry.
- `src/modules/site/components/app-shell.tsx` is the shell layout: it writes the title and meta
  tags, which React hoists into the head, where Efkit puts the browser's script and stylesheets.
- `src/modules/site/components/visitors.tsx` follows the `Visits` action's `Stream` from a
  `useEffect`, with `for await`, and aborts the call when the component unmounts.
- `src/modules/users/components/user-detail.tsx` calls the `FindUser` action from a button with
  `useDispatcher`, and keeps the answer in component state.
- `src/modules/users/components/users-list.tsx` reads the router with `useRouter` and shows the
  detail page in its `details` slot, which is a React node under `slots.details`.
- `src/assets/components.css` holds the components' styles: a React component has no scoped
  `<style>`, so the stylesheet is listed in `styles` with the global one.

Links navigate in the browser: the shared layouts stay mounted, with their state, and the active
link follows `useRouter()`.

## Tests

`test/pages.test.ts` makes the same visible-text assertions as the Ripple example's, served in
process without a socket; `test/routes.test.ts` checks the types of the routes `@efkit/vite`
registered with the React router.
