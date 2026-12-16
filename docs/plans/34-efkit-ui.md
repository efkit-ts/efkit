# Efkit UI plan

> For the agent shipping the Efkit UI. Kind: procedure.

Ship the Efkit UI foundation with Ripple as its first runtime, from the proof of
concept that `packages/ui` holds. The spec is
[#114](https://github.com/efkit-ts/efkit/issues/114). Ripple is the first
runtime by decision; React and Vue follow the same contract.

## The shape, as proven

Routing is flat and the path decides; composition is declared by the host.
No module knows another module's parent or children.

```ts
@Layout(AppLayout, { path: "/", slots: [UserMenuSlot] })
class AppLayoutModule {}

@Layout(UserLayout, "/users") // a shell over a prefix, with its own load()
class UserLayoutModule implements UiPageModule<string> {}

@Slot(UserDetail) // an island its host renders by name
class UserDetailSlot implements UiSlotModule<User> {}

@Page(UserList, { path: "/users/:id?", slots: [UserDetailSlot] })
@UseModule(UsersApiModule)
class UsersPage implements UiPageModule<User[]> {
  *load() {
    /* … */
  }
}

@Module()
@UseModule(UsersApiModule)
@UseUi({ path: "/", routes: [AppLayoutModule, UserLayoutModule, UsersPage] })
class AppModule {}
```

The server entry provides the runtime beside the HTTP server's layer, as it
provides `HttpServer` for `UseHttp`:

```ts
NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([NodeServices.layer, NodeHttpServer.layer(server), RippleUiPlatform.layer()]),
  ),
);
```

## Facts

### Modules and scope

- `@Page(Component, path | { path, slots? })` in
  `packages/ui/ui-platform/src/decorators/page.ts` applies `@Module()`,
  declares the page (component, absolute route, slots) under the
  `uiMetadata.page` token, and imports its slots. A page has a URL; it is
  matched by its path. `:name` is a param, `:name?` an optional one that
  yields to a required one at the same place, `*name` a splat.
- `@Layout(Component, path | { path, slots? })` in
  `packages/ui/ui-platform/src/decorators/layout.ts` declares a shell over a
  static route prefix, with an optional `load()`. A page renders inside every
  layout whose path is a prefix of its route, outermost first; with
  `exact: true`, only the pages whose route is that path, trailing optional
  params aside (`packages/ui/ui-platform/src/lib/ui-chains.ts`). Layouts and
  pages do not import each other; a section's shared services come from an
  ordinary module each page imports.
- `@Slot(Component, { name? })` in
  `packages/ui/ui-platform/src/decorators/slot.ts` declares an island: a
  component with an optional `load()`, rendered by its host under the module's
  name. The host (a page or a layout) lists it in `slots`, so the slot is
  gated by the host's path. A slot is never served and never listed in
  `routes`.
- `@UseUi({ path?, routes })` in
  `packages/ui/ui-platform/src/decorators/use-ui.ts` is a `createDecorator`
  options-first decorator, applied once on the root module. `routes` is the
  pages and layouts, flat, or the folder the Vite plugin discovers them from.
  It imports every route, registers
  `UiModule.configure({ routes, path })`, and applies one
  `UseHttp({ handlers })` whose handlers are one generated `@Get` class per
  page, beside the server actions route.
- HTTP routes belong to the module that applies `UseHttp`:
  `packages/http/http/src/routing/registered-routes.ts` reads the handlers of
  each `HttpModule` use and records that module as the owner. The root module
  therefore owns every page route.
- A page's `load()` still reads through the page's own visibility.
  `packages/ui/ui-platform/src/services/ui-module-view.ts` puts a
  `methodDependency` reader for `DIContainer` on the page, layout or slot
  prototype; `packages/core/core/src/providers/create-provider-plan.ts` binds
  it when Efkit constructs the module, and the pipeline runs each `load()`
  through `runFactory` with that view as its host. A read the module cannot
  see fails as every DI read does (`HiddenModule cannot access provider`).
- Everything is resolved once. `packages/ui/ui-platform/src/services/compile-ui.ts`
  resolves every page, its layout chain and every slot through the UI
  module's view the first time a request arrives (module instances exist only
  after init), and a request then only reads its page's entry:
  `packages/ui/ui-platform/src/services/render-page.ts`.
- `load()` runs outermost layout first, then the page, then each slot in its
  own module. A page's `parents` is the layouts' data, outermost first; a
  layout's `parents` is the outer layouts'. `UiPageInput` also carries the
  handler's `event`, on the server only.
- `PageProps<Data, Slots, Parents>` carries `{ params, data, parents, context, slots }`;
  `context` is `UiPageContext`, the request's absolute URL and its query,
  serialized with the page so the browser reads the same value.
  `LayoutProps` adds `children`; `SlotProps` is `{ data, params }`. All three
  are in `packages/ui/ui-platform/src/types/ui.ts`.
- `@UseUi` takes its routes as an array, not a generator: the decorator needs
  the classes when it registers the routes. A string `routes` is discovery,
  which needs the Vite plugin, and throws a clear error until then. `path` is
  the mount path; every route must sit under it.

### The modal case

The list is a page whose route covers both URLs; the detail is a slot on it;
the params gate the markup. `/users` renders the list; `/users/42` the list
with the modal over it, on a hard load and a soft navigation alike, with no
interception rule. A full-page detail is a separate page at `/users/:id`
without the slot; the required param outranks the optional one, so it wins the
main match.

### Ripple

- `ripple@0.6.1` compiles `.tsrx` files through `@ripple-ts/vite-plugin`;
  `ripple/server` exports `render(component, { signal })`, which returns the
  head, the body and the first error, and `executeServerFunction`. Ripple
  core has no router; routing is Efkit's.
- `packages/ui/ui-platform-ripple/src/services/ripple-root.ts` turns the view
  into one root component: each layout wraps the next through a universal
  children element (`packages/ui/ui-platform-ripple/src/lib/ripple-element.ts`),
  and each slot becomes an element that runs in its own environment
  (`packages/ui/ui-platform-ripple/src/services/slot-element.ts`).
- A component reads its props once, when it renders: the compiler destructures
  them at invocation. A slot or `children` is therefore a stable element, and
  a reactive one re-renders its own branch inside the runtime's blocks
  (`render`, `branch`, `destroy_block`), which is what
  `packages/ui/ui-platform-ripple/src/client/ui-route.ts` does: the shared
  layouts stay mounted across a navigation and only the page swaps.
- `packages/ui/ui-platform-ripple/src/services/ripple-renderer.ts` renders
  that root with `ripple/server` and throws the top-level error Ripple
  catches, so a failed render reaches the HTTP error handlers.
- Ripple stamps each `trackAsync` call its compiler can see. A wrapper that
  calls `trackAsync` loops forever on the server, so
  `packages/ui/ui-platform-ripple/src/services/use-effect-query.ts` returns
  the compute and the component writes `trackAsync(useEffectQuery(...))`.
  An `@try` block must be a component's single output; inside a fragment it
  loops as well.
- A server function is a `module server` export whose client stub posts a
  devalue body to `/_$_ripple_rpc_$_/<hash>`. The runtime is a host service:
  `UiPlatform` (`packages/ui/ui-platform/src/services/ui-platform.ts`) is the
  contract, `RippleUiPlatform.layer`
  (`packages/ui/ui-platform-ripple/src/services/ripple-ui-platform.ts`)
  provides it beside the HTTP server's layer, and `UiModule` reads it through
  `serviceKey`, as `HttpModule` reads `HttpServer`. The browser entry
  (`packages/ui/ui-platform-ripple/src/client/track-ui-page.ts`) routes the
  call to the platform's route `/_$_efkit_ui_$_/actions/<hash>` and tags it
  with the page in the `x-efkit-page` header; `UiActionsHandler` refuses a
  cross-origin POST as Waku's request handler does, and hands the call to the
  runtime's `call`.
- The browser entry (`@efkit/ui-platform-ripple/client`) reads the payload
  the server wrote into `packages/ui/ui-platform/src/lib/ui-document.ts`,
  builds one environment from the application's Layer, and mounts or
  hydrates the matching page. Ripple adopts the server's markup when the
  document markers match. Unmounting aborts a `trackAsync` query, which
  interrupts its Effect, so the resource the query acquired is released.

### Tooling

- `.tsrx` files run in Vitest through two projects in `vitest.config.ts`:
  `ui-ripple-server` with the Ripple plugin in SSR mode and Node conditions,
  `ui-ripple-client` with jsdom and browser conditions. The unit project
  excludes them.
- The committed hydration document
  `packages/ui/ui-platform-ripple/test/fixtures/hydration/dashboard.html` is
  the exact server output and is excluded from formatting in `.oxfmtrc.json`.
- `packages/core/core/src/runtime.ts` exports `runFactory` and `FactoryHost`,
  which `uiWork` uses to run a page's generator with a module's view.

### Proof matrix

The proof of concept holds the gates of #114 for Ripple. Each line is a test
in the repository, not a mock.

| Gate                                                       | Proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. A native component consumes Effect from a Layer         | `packages/ui/ui-platform-ripple/test/client/mount.test.ts`: resolves an Effect service, runs an Effect from an event handler repeatedly, renders the result.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 2. Module visibility through `createApplication`           | `packages/ui/ui-platform/test/ui.test.ts` and `packages/ui/ui-platform-ripple/test/server/pages.test.ts`: a page reads its module's services; a page whose `load()` reads a service its module cannot see fails with 500.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 3. Layouts by path, the `load()` chain, slots              | `ui.test.ts` and `pages.test.ts`: a page renders inside every layout its route sits under, each `load()` in its module, outermost first; a slot renders where the page writes it with its own data.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 4. Queries, callbacks and server actions                   | `mount.test.ts`: a failing query shows its catch branch, an unmounted query is aborted and releases its resource, concurrent queries stay isolated, one environment serves repeated work. `packages/ui/ui-platform-ripple/test/server/actions.test.ts`: a server function runs in the page's environment and reuses the application's service; a cross-origin call is refused.                                                                                                                                                                                                                                                                       |
| 5. Concurrent SSR, mixed API and pages, persistent layouts | `packages/ui/ui-platform-ripple/test/server/isolation.test.ts`: concurrent requests keep their own request-lifetime values, released on success, failure and abandonment; API handlers and pages run in one application. `packages/ui/ui-platform-ripple/test/client/navigation.test.ts`: a navigation keeps the shared layouts mounted with their state, swaps the page, and releases the old page's resources.                                                                                                                                                                                                                                     |
| Hydration and the modal                                    | `packages/ui/ui-platform-ripple/test/server/hydration.test.ts` and `packages/ui/ui-platform-ripple/test/client/hydrate.test.ts`; `pages.test.ts` for `/users` and `/users/:id`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 6. The `@efkit/vite` plugin                                | `packages/ui/ui-vite/test/vite.integration.test.ts`: `vite build` builds the browser and the server and the built application serves pages, hashed assets and a server action; `vite` serves the browser through Vite, the application through its proxy, the same action, and restarts on a change. `proxy-upgrade.test.ts` relays a WebSocket handshake and frames; an upgrade endpoint of the example, run through `vite` in a probe, echoed a frame from Node's `WebSocket` while Vite's `vite-hmr` channel still connected. `examples/example-ui` ran in a real browser in both modes: hydration, a client callback, a server action, Tailwind. |

`pnpm vitest run packages/ui` runs the unit tests; `pnpm test:integration` runs gate 6.

## Decisions

Accepted, and built unless the entry says otherwise.

- **Start with `vite`.** `@efkit/vite` takes `src/main.ts` as its entry. In
  development Vite serves the browser's modules, assets and hot updates, and
  the plugin runs `main` in a child process on a free `PORT` and forwards
  every request Vite does not serve to it; a source change restarts the
  child. Production is `vite build`, then `node dist/server/main.js`. Hot
  replacement is development only. Proven in a real browser and by
  `packages/ui/ui-vite/test/vite.integration.test.ts`.
- **Assets and CSS through Vite.** Tailwind, PostCSS and Sass run as Vite
  configuration; the `styles` option links a stylesheet in the page and imports
  it in the browser entry. The plugin generates `virtual:efkit/assets`: `head`,
  the tags of the page's script and stylesheets (Vite's client in development,
  the manifest's hashed files in production), and `files`, the built folder
  for `UseHttp({ static })`. `public/` is copied into the browser build.
- **The layout writes the `<head>`.** Ripple 0.6.1 renders neither `<html>`
  nor `<body>` from a component, and template control flow does not work
  inside `<head>`, so `uiDocument` keeps the outer document and a root layout
  renders `<head>` with the generated tags through `Fragment innerHTML`. The
  guide and the scaffold show that layout; the platform adds nothing to it.
- **`"use server"`, file first.** A module whose first statement is
  `"use server"`, in a file of any name and place (the plugin finds it by the
  directive), exports server functions. The browser gets calls to the hashed
  `/_$_efkit_ui_$_/actions/<hash>` route, as Effects so `yield*` reads them
  as it reads the server's function; the plugin registers the modules, and
  the `module server` functions of `.tsrx` components, with the runtime from
  the server entry (`registerServerFunctions`), so `main.ts` names none. The
  inline form is built: a function expression whose body starts with
  `"use server"`, inside a component, stays in the server module, exported
  as `__efkitInline<n>` for the runtime to register, and the browser module
  calls it by the hash of that name. The transform parses the component with
  Ripple's parser, rejects a captured component variable such as
  `count.value` (the body takes it as an argument), and drops the imports only
  the body used. There is no automatic split: the boundary is always written.
- **The plugin is renderer-neutral.** `efkit({ renderer })` in `@efkit/vite`
  takes a `UiViteRenderer`: the renderer's compiler plugins, the component
  extension, the browser mount, the server-action calls and the server
  functions a component declares. `ripple()` from
  `@efkit/ui-platform-ripple/vite` is the first; the plugin names no renderer,
  and its unit tests run it with another.
- **The browser bundle carries no server wiring.** The browser reads the pages'
  module graph and serves nothing, so the browser build (a) resolves
  `@efkit/ui-platform` and the renderer's package to browser entries
  (`@efkit/ui-platform/client`, whose `@UseUi` records the routes with a
  `UiClientModule`), (b) removes the decorators imported from server-only
  packages (and the `serverOnly` option's) from the application's files, with
  the imports only they used, and (c) marks `jmespath`, which `@efkit/utils`
  imports for `format`, as free of side effects. No list in the plugin names
  them: each package's `efkit` field in its `package.json` says it. A package
  with `efkit.browser` (`true` for its own entry, or the subpath of a browser
  entry) is safe in the browser; every other `@efkit/*` package is server-only;
  `efkit.pure` lists the dependencies that have no side effects. Measured on
  `examples/example-ui`: the browser script went from 424 kB (135 kB gzip) to
  185 kB (59 kB gzip). What is left, from the sourcemap: Effect 58 kB (its core
  runtime: `Effect`, `Layer`, `Context`, `Scope`, `ManagedRuntime`, `Fiber`;
  no Schema, Stream or platform modules, and one version), Ripple 43 kB,
  `@efkit/core` 24 kB, `devalue` 11 kB, the platform and renderer 14 kB. A
  client navigation mounts the page in the browser, where a component's
  query has the browser's Layer only, so it reaches a module's service through
  a server action. The example's Dashboard does.
- **Effect modules: the root import is tracked, the subpaths are not.** Bundle
  size and tree-shaking are watched for what the browser takes from the root
  `effect` import (Effect's core runtime is 58 kB today; `Schema` adds 41 kB,
  `Stream` and `Sse` 34 kB, `SubscriptionRef` 14 kB, measured). The
  `effect/<name>` subpaths (`effect/ui`, `effect/reactivity`, `effect/devtools`,
  `effect/encoding`) are not tracked: Efkit imports one where a feature needs it,
  such as `effect/ui/Route` for the router. State shared between components is
  Effect's `Atom`, fed to a Ripple `track` by a subscription the application
  writes; Efkit ships no `useAtom` because the users who want atoms know Effect
  (proved in jsdom, shown in the recipes). A stream hook adapts a `Stream` to
  Ripple's `trackAsync`; `SubscriptionRef` holds server state a page streams
  live; `Request`, `RequestResolver`, `Resource` and `Cache` are the candidates
  for batching loads.
- **The routes are found by their files.** `@UseUi({ routes })` takes modules,
  the namespaces of files (`import * as pages from "./pages"`), a glob string
  or a `RegExp` (`/\/pages\/.*\.ts$/`). The plugin replaces a glob with
  `import.meta.glob(…, { eager: true })` and a `RegExp` with the imports of
  the project's files whose root-relative path it matches (a scan that skips
  `node_modules`, `dist` and dot folders; the module is invalidated when a
  file is added or removed in development). Each namespace's exports marked
  `@Page` or `@Layout` are the routes. Without the plugin a glob or `RegExp`
  throws.
- **Server actions are found by `"use server"`.** A file whose first statement is
  the directive is an action module, whatever its name or place; the plugin
  scans for them and generates `virtual:efkit/actions` with explicit imports.
- **Data stays fresh.** `router.refresh()` loads the current URL again; a
  navigation clears the layout levels from the first one whose data changed,
  so a shared layout shows what its `load()` returned last.
- **Streams.** A server action may return an Effect `Stream`, which Ripple's
  RPC streams as `application/x-ripple-stream`; `useEffectStream(work)` feeds
  it to `trackAsync`, and the stream's finalizer runs when the component is
  gone. `SubscriptionRef.changes` is the server state the example follows live.
- **Pages stream when asked to.** `RippleUiPlatform.layer({ streaming: true })`
  renders with `ripple/server`'s `createStream`: the document's frame comes
  from a template, the shell goes out at once and a `@try` block still waiting
  follows when its query settles. A shell that throws is caught before the
  first byte (the render's `rootBoundary.catch` records it), so the error page
  and status still apply; a client that goes away aborts the render and
  releases the request's values. Off by default, since a page that streams
  sends the fallback of a pending block first.
- **Slot names come from the server.** The payload lists each host's slot names,
  because the browser's minified class names are not them.
- **The Effect devtools are a dev option.** `efkit({ renderer, devtools: true |
  { url } })` provides `DevTools.layer(url)` to the browser's Layer in
  development only; every page run is a span named `efkit.ui.run`.
- **Typed routes use `effect/ui/Route`.** `@Page(Component, route)` takes a `Route`
  (`Route.make(path, { params, search })`, from a `Route.union` the application
  also uses for `href`). The server matches the route's path as before, decodes
  `params` and `search` with the route's own parser (a decode failure is a
  `RouteNotFound`, so a 404 and the matching error page), and passes them to
  `load()`, the component and the payload, so the browser reads decoded values
  and needs no Schema for them. `PageRouteProps<Route>` types the component.
  The example's Dashboard declares `range` this way. Built; proven in
  `packages/ui/ui-platform/test/ui.test.ts` and in a real browser (hard load
  and client navigation). The browser bundle with `Route` and `Schema` grew
  from 185 kB to 239 kB (59 to 76 kB gzip). Not built: a route table generated
  from the decorators, and an optional `:id?` param (Route has none).
- **Scaffolder.** `efkit create --name <name> --ui ripple` generates a
  Vite-started application. `--cli` is refused. With `--runtime bun` Vite
  builds and serves in development on Node (`tsrs`'s compiler client needs
  Node's process pipes) and `start` runs `bun dist/server/main.js`; the same
  server entry, with `NodeHttpServer`, runs on Bun, and so does one written
  with `BunHttpServer` (both proven on `examples/example-ui`: pages, the 404,
  streamed chunks, server actions, hydration).
- **Layout.** The scaffold and the example keep `src/main.ts`, `src/app.ts`,
  `src/styles.css`, `public/` and modules under `src/modules/<name>/<kind>/`:
  one folder per kind, no layers and no nesting. The renderer decides which
  kinds are its own, in `uiArchitecture(framework)` in `@efkit/config` (Ripple:
  `components`, `pages`, `layouts`, `slots`, `hooks`, `tracks`, `atoms`); they
  may use the module's other kinds. Every other kind (`services`, `actions`,
  `contracts`, ...) may use Efkit and Effect but not the renderer's packages
  or the renderer's kinds. `@efkit/config/oxlint/ripple` is the lint profile;
  `@efkit/oxlint-plugin` dependency policies gained `ignore` to express it.
- **The browser entry is an Effect program on a host layer.** The server's
  `main.ts` provides `RippleUiPlatform.layer()` beside the HTTP server and runs
  with `NodeRuntime.runMain`; the browser entry provides `RippleBrowser.layer()`
  and runs `RippleBrowser.mount(AppModule)` with `@effect/platform-browser`'s
  `BrowserRuntime.runMain`, which reports a failure and interrupts the program
  on `pagehide`. `@effect/platform-browser` also has the layers for browser
  services (`BrowserKeyValueStore`, `BrowserHttpClient`, `IndexedDb` and
  others) that `services` takes. `RippleBrowser.mount` hydrates the page, routes server
  actions, and unmounts when interrupted; it is the only way in, and the function
  it calls to mount is internal. The literal Efkit form, `createApplication(ClientModule)` in the browser,
  is not planned: `@efkit/app` is server-shaped and would bring back what the
  browser build removes. Proven in jsdom
  (`test/client/browser.test.ts`) and in a real browser.
  The host holds the browser's Layer in a `ManagedRuntime`, built once and
  disposed with the page: `Effect.scoped(Layer.build(layer))` released a
  resource the Layer acquired as soon as it was built.
- **`effect/ui`, proposed, not adopted.** It is a full Elm-style runtime
  (`Component` with Model, update and view, a virtual-DOM `Renderer`, `html/*`
  hosts), unstable in 4.2.0. It cannot render Ripple's components, so it is a
  candidate fourth runtime, not a part of the Ripple one. Four of its modules
  stand apart from `Component`: `Route` (typed route unions with Schema params
  and search, `parse` and `print`, a base path, a `*` rest and a 404 catch-all)
  covers the router's path building without `fast-qs`; `Query` (a keyed cache
  with freshness, shared in-flight fetches and server dehydration, usable from
  plain Effect with `Query.layer()`) could back `useEffectQuery` and replace
  the browser re-running a query the server answered; `Atom` with
  `AtomRegistry` (not `UiAtom`, which needs a `Component`) could feed a Ripple
  `track` through a small hook; `Router` and `Command` need `Component`. The
  `Renderer` mounts `Component` trees through a public `Host<Node>` (create,
  set attribute, insert, remove, events), diffing a virtual DOM per component;
  Ripple compiles to direct DOM operations and has no such tree, so `Renderer`
  helps only a fourth runtime built on `Component`, with `HtmlServer`,
  `HtmlHydrate` and `BrowserHost` for rendering and hydration. The adoption
  tracker's `ui` rows stay `unsure` until you decide.
- **Error pages are root declarations.** `@ErrorPage(Component, matcher?,
  { status? })` stacks on the class that carries `@UseUi`; the matcher is a
  status, `"4xx"`/`"5xx"`, an error class, or nothing. Specificity picks the
  page (status, error class, range, any), not order. `@UseUi` registers one
  generated error handler in `UseHttp({ errorHandlers })`, which renders the
  component inside the layouts whose path prefixes the request, with the
  page's props and `status`, and writes the failure's status. A request that
  does not accept HTML, and the server-action route, keep their plain
  responses. The payload carries `error: { status, page }` so the browser
  hydrates the same declaration. Built; the example has a 404 and a 5xx page.
- **A router namespace.** `@efkit/ui-platform/router` exports `href`, which builds
  an address from a route path (`href("/users/:id", { id: 1 }, { query })`), with
  the parameters typed from the literal path. `@efkit/ui-platform-ripple/router`
  exports `useRouter`: the `url`, `params` and `query` of the page (reactive),
  `navigate`, `back` and `forward`. The page context stays in the page's props.
  The browser's `mountUi` builds the router over `uiRoute`: a click on a
  same-origin link, `navigate` and popstate fetch the page, read its payload,
  swap the view and update the address and title, with the shared layouts kept
  mounted; anything it cannot show (another origin, an error, no match) is a
  full load. Built and proven in jsdom (`test/client/router.test.ts`) and in a
  real browser on the example. A generated route table, for autocompletion of
  the paths a project has, is not built.

## Decisions

Accepted for the steps below; each is a design to prove, not a shipped
behavior.

- **Start with `vite`.** An application starts with the `vite` command and
  needs no hand-written server script. `@efkit/vite` takes `src/main.ts` as
  its entry and loads it through Vite's SSR module loader. In development the
  plugin forwards the requests the Efkit router handles and leaves assets and
  HMR to Vite; production is `vite build` followed by running the built
  `main`. `examples/example-ui/serve.mjs` is today's stand-in for this plugin.
  A spike proves the forwarding before the plugin is built.
- **Assets and CSS through Vite.** Tailwind, PostCSS and Sass run as Vite
  configuration. The document takes a list of head tags from the plugin: the
  Vite client and stylesheet links in development, the hashed `<link>` and
  `<script type="module">` tags from the build manifest in production. `public/`
  is served as is; `src/assets/` is imported and hashed.
- **`<html>` belongs to a root layout.** The document shell becomes a
  component in the app-shell module, with slots for head tags and the client
  entry, instead of markup `uiDocument` writes. Ripple's scoped CSS stays
  inlined in `<head>`.
- **`"use server"`, file first.** A file that starts with `"use server"`
  (`bump.action.ts`) exports server functions; the plugin generates the
  browser stub for the hashed `/_$_efkit_ui_$_/actions/<hash>` route and the
  `serverFunctions` registry, and keeps the file and its `serviceKey` reads out
  of the browser bundle. The inline form inside `useEffectCallback` follows,
  with the rule that the extracted body captures no client locals.
- **Scaffolder.** `efkit create --ui ripple` generates the layout below with
  a `vite` start script, after the plugin exists. It is Node-only until the Bun
  path is proven.
- **Layout.** A UI application keeps `public/`, `src/assets/`, `src/main.ts`
  and `src/app.module.ts`. Feature modules live in `src/modules/<name>/` with
  `pages/`, `layouts/`, `components/`, `actions/` and an `index.ts` that
  publishes what the module exports; the app-shell module holds the root
  layouts. `src/shared/` holds `lib/`, `contracts/` and `components/`, is the
  lowest layer, imports no module and holds no domain logic. Modules do not
  import one another. The UI variant is added to `examples/AGENTS.md` when the
  scaffolder template ships.

## Steps

1. **Keep the foundation.** `packages/ui/ui-platform` and
   `packages/ui/ui-platform-ripple` stay as the first two packages: the
   platform holds the decorators, the route patterns, the compiled plan, the
   page pipeline and the runtime contract; the Ripple package holds the
   renderer, the server actions, the client route and the browser entry.
   Review the public surface in `packages/ui/ui-platform/src/index.ts` and
   `packages/ui/ui-platform-ripple/src/index.ts` before the first release.

2. **Build `@efkit/vite`.** Done: the plugin (`packages/ui/ui-vite`) compiles
   `.tsrx` and the decorators, runs `main` in development, generates the
   browser entry, the asset tags and the action registry, and builds the
   browser and the server, and finds the routes by glob or `RegExp`. The route
   table is a `Route` union, not generated code.

3. **Run the application.** Done: `src/main.ts` runs the application with
   `NodeRuntime.runMain`, provides the host's `HttpServer` and the runtime
   layer, and `UseHttp({ static })` serves the built assets. The same entry runs on Bun.
   Evaluate `effect/Runtime` (`makeRunMain`) for it, as the adoption tracker
   plans.

4. **Scaffold it.** Done: `efkit create --name <name> --ui ripple`.

5. **Document the integration.** Done: the documentation's UI section, the
   package READMEs, `packages.md` and `architecture.md`. When React or Vue
   support is implemented, add verified renderer-specific examples in
   synchronized code tabs that remember the selection across pages; leave
   shared examples untabbed.

6. **Build the router.** Done: `href`, `useRouter` and client navigation, as
   described in Decisions; the route table is a `Route` union.

7. **Compile ourselves where Ripple stops.** Ripple 0.6.1 renders no `<html>`,
   has no control flow in `<head>`, and gives the browser the whole module
   graph. A compiler of our own for `.tsrx` would remove the layout's
   `innerHTML` workaround. The browser bundle strip is built (see Decisions);
   evaluate the rest against the cost of tracking Ripple.

8. **Close.** Delete this plan when the last step ships.

## Not proven

- A route table generated from the decorators: `effect/ui/Route` unions give
  typed `href`s instead.
- Vite itself on Bun: the development server and the build need Node.
- `runMain` on `effect/Runtime`.
- A slot's `load()` runs for its host on every request, including one where
  the host hides the slot; a slot whose load is expensive returns early when
  its gating param is absent.
- A `load()` Effect reads the application's Effect context, not the page's.
  Class providers are page-scoped through the container view; an Effect key a
  page module registers in a hook is not projected into its `load()`.
- A class service is read in the outer generator of a `load()` or a server
  function. A nested generator runs through `invoke`, with no module view.
