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
    Effect.provide([
      NodeServices.layer,
      NodeHttpServer.layer(server),
      RippleUiPlatform.layer({ serverFunctions }),
    ]),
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

| Gate                                                       | Proof                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. A native component consumes Effect from a Layer         | `packages/ui/ui-platform-ripple/test/client/mount.test.ts`: resolves an Effect service, runs an Effect from an event handler repeatedly, renders the result.                                                                                                                                                                                                                                                     |
| 2. Module visibility through `createApplication`           | `packages/ui/ui-platform/test/ui.test.ts` and `packages/ui/ui-platform-ripple/test/server/pages.test.ts`: a page reads its module's services; a page whose `load()` reads a service its module cannot see fails with 500.                                                                                                                                                                                        |
| 3. Layouts by path, the `load()` chain, slots              | `ui.test.ts` and `pages.test.ts`: a page renders inside every layout its route sits under, each `load()` in its module, outermost first; a slot renders where the page writes it with its own data.                                                                                                                                                                                                              |
| 4. Queries, callbacks and server actions                   | `mount.test.ts`: a failing query shows its catch branch, an unmounted query is aborted and releases its resource, concurrent queries stay isolated, one environment serves repeated work. `packages/ui/ui-platform-ripple/test/server/actions.test.ts`: a server function runs in the page's environment and reuses the application's service; a cross-origin call is refused.                                   |
| 5. Concurrent SSR, mixed API and pages, persistent layouts | `packages/ui/ui-platform-ripple/test/server/isolation.test.ts`: concurrent requests keep their own request-lifetime values, released on success, failure and abandonment; API handlers and pages run in one application. `packages/ui/ui-platform-ripple/test/client/navigation.test.ts`: a navigation keeps the shared layouts mounted with their state, swaps the page, and releases the old page's resources. |
| Hydration and the modal                                    | `packages/ui/ui-platform-ripple/test/server/hydration.test.ts` and `packages/ui/ui-platform-ripple/test/client/hydrate.test.ts`; `pages.test.ts` for `/users` and `/users/:id`.                                                                                                                                                                                                                                  |
| 6. The `@efkit/vite` plugin                                | Not proven; step 2 below.                                                                                                                                                                                                                                                                                                                                                                                        |

`pnpm vitest run packages/ui` runs the thirty-five tests.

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

2. **Build `@efkit/vite`.** A Vite plugin that runs Ripple's compiler through
   `@ripple-ts/vite-plugin` and Efkit's compiler through the same transform
   `pnpm build` uses, so `.tsrx` pages keep their `serviceKey` bindings in
   the browser bundle; that lists discovered routes for `routes: "./pages"`
   through `import.meta.glob`; and that generates the typed router from the
   decorators, as TanStack Router generates `routeTree.gen.ts`: the route
   table, `UiParams<R>`, and typed `Link`, `navigate` and `useParams`.
   Decorator-declared paths cannot be inferred by TypeScript, which is why the
   table is generated; `PageProps` typing is local and inferred. Prove the
   plugin with the hydration fixture served by Vite's dev server, then with a
   production build. The plugin also carries the decisions above: the `main.ts`
   entry and request forwarding, asset and CSS tags in the document, the root
   layout that owns `<html>`, and the `"use server"` transform.

3. **Run the application.** `RippleRuntime.runMain` creates the application,
   provides the host's `HttpServer` and the runtime layer, and serves the
   built assets. Evaluate `effect/Runtime` (`makeRunMain`) for it, as the
   adoption tracker plans, and `@ripple-ts/adapter` for Bun.

4. **Scaffold it.** Add the UI template and `--ui ripple` to
   `apps/efkit/src/modules/create` once step 2 ships, with the versions pinned
   in `versions.ts`.

5. **Document the integration.** The documentation's UI section, its own
   navigation entry as Extensions is, describes the decorators, the lifecycle
   boundaries proven above and the limitations below; `packages.md` and
   `architecture.md` already list the packages under the `ui` band. When React
   or Vue support is implemented, add verified renderer-specific examples in
   synchronized code tabs that remember the selection across pages; leave
   shared examples untabbed.

6. **Close.** Delete this plan when the last step ships.

## Not proven

- The Vite plugin, the asset pipeline, discovery by path and the typed router
  (steps 2 and 3).
- Vite and Efkit sharing one HTTP listener in development, the `"use server"`
  transform, and the UI scaffolder template (steps 2 and 4).
- Streaming SSR: `render` returns a whole document.
- Bun: the server functions use `@ripple-ts/adapter-node`'s hash and async
  context; `@ripple-ts/adapter` defines the primitives Bun needs.
- `runMain` on `effect/Runtime`.
- A client navigation keeps a shared layout mounted with the props of the view
  that mounted it; refreshing a layout's data on navigation is a policy the
  client route does not have yet, and hydrating into a reactive route is not
  proven either: the persistence proof mounts without server markup.
- A slot's `load()` runs for its host on every request, including one where
  the host hides the slot; a slot whose load is expensive returns early when
  its gating param is absent.
- A `load()` Effect reads the application's Effect context, not the page's.
  Class providers are page-scoped through the container view; an Effect key a
  page module registers in a hook is not projected into its `load()`.
- A class service is read in the outer generator of a `load()` or a server
  function. A nested generator runs through `invoke`, with no module view.
