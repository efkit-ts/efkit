# Efkit UI plan

> For the agent shipping roadmap item 34. Kind: procedure.

Ship the Efkit UI foundation with Ripple as its first renderer, from the proof
of concept that `packages/ui` holds. The roadmap item is
[34. Efkit UI](../roadmap.md); the spec is
[#114](https://github.com/efkit-ts/efkit/issues/114). Ripple is the first
renderer by decision; React and Vue follow the same contract.

## The shape, as proven

A page or layout is a module. `@UseUi` is applied once, to the application's
root module, and registers every page with one `UseHttp`:

```ts
@Layout(AppLayout)
class AppLayoutModule {}

@Page(UserPage, { path: "/:id", parent: UsersModule, layout: AppLayoutModule })
@UseModule(UserApiModule)
class UserModule implements UiPageModule<User> {
  *load({ params }) {
    const users = yield* serviceKey(UserApiModule);
    return users.find(params.id);
  }
}

@Module()
@UseModule(UserApiModule)
@UseUi({ path: "/", pages: [UsersModule, UserModule] })
class AppModule {}
```

The module declares; the platform serves. The page's `@Get` route, the
pipeline that runs each `load()` and the document around the render belong to
the platform, and the component stays native to Ripple. The server entry
provides the runtime beside the HTTP server's layer, as it provides
`HttpServer` for `UseHttp`:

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

- `@Page(Component, path | { path, layout, parent })` in
  `packages/ui/ui-platform/src/decorators/page.ts` applies `@Module()`,
  declares the page (component, full route, layout, parent) under the
  `uiMetadata.page` token, and imports the layout and parent it names. It
  registers no HTTP and no event.
- `@Layout(Component, { parent })` in
  `packages/ui/ui-platform/src/decorators/layout.ts` does the same for a
  shell: `@Module()`, the declaration, and the import of the layout it nests
  in.
- `@UseUi({ path, pages })` in
  `packages/ui/ui-platform/src/decorators/use-ui.ts` is a `createDecorator`
  options-first decorator, applied once on the root module. It imports every
  page, registers `UiModule.configure({ path, pages })`, and applies one
  `UseHttp({ handlers })` whose handlers are one generated `@Get` class per
  page: a `UiRouteHandler` whose `handle` is the prebuilt page pipeline.
- HTTP routes belong to the module that applies `UseHttp`:
  `packages/http/http/src/routing/registered-routes.ts` reads the handlers of
  each `HttpModule` use and records that module as the owner. A page
  therefore cannot own its route without its own `UseHttp`, which is why the
  root module owns every page route.
- A page's `load()` still reads through the page's own visibility.
  `packages/ui/ui-platform/src/services/ui-module-view.ts` puts a
  `methodDependency` reader for `DIContainer` on the page or layout
  prototype; `packages/core/core/src/providers/create-provider-plan.ts` binds
  it when Efkit constructs the module, and
  `packages/ui/ui-platform/src/services/render-page.ts` runs each `load()`
  through `runFactory` with that view as its host. A read the module cannot
  see fails as every DI read does (`HiddenModule cannot access provider`).
- The route handler reads the page instance through `methodDependency` bound
  to the page class, which the root module can resolve because `@UseUi`
  imports the page. `UiModule` is global, so every module's handlers read
  `UiServer`; its configured subclass imports the pages, so its container
  view resolves any page by pathname, which the server functions need.
- A module imports only the module it nests inside, so a chain of parents or
  layouts resolves from the page outward: the page resolves its layout, that
  layout resolves the next. `DIContainer.resolve` is an Effect and is read
  with `yield*`. A module's own view comes from `yield* serviceKey(DIContainer)`
  in a `use` factory; `module.get(DIContainer)` throws `Missing provider`.
- `@UseUi` takes its pages as an array, not a generator: the decorator needs
  the classes when it registers the routes. `path` is the mount path; every
  page's route must sit under it, or `uiPlan` rejects the mount at startup.

### Ripple

- `ripple@0.6.1` compiles `.tsrx` files through `@ripple-ts/vite-plugin`;
  `ripple/server` exports `render(component, { signal })`, which returns the
  head, the body and the first error, and `executeServerFunction`. Ripple
  core has no router; routing is Efkit's.
- `packages/ui/ui-platform-ripple/src/services/ripple-root.ts` turns the view
  into one root component: each layout wraps the next through a universal
  children element (`packages/ui/ui-platform-ripple/src/lib/ripple-element.ts`),
  which both runtimes call with the arguments they have.
- `packages/ui/ui-platform-ripple/src/services/ripple-renderer.ts` renders
  that root with `ripple/server` and throws the top-level error Ripple
  catches, so a failed render reaches the HTTP error handlers.
- Ripple stamps each `trackAsync` call its compiler can see. A wrapper that
  calls `trackAsync` loops forever on the server, so
  `packages/ui/ui-platform-ripple/src/services/use-effect-query.ts` returns
  the compute and the component writes `trackAsync(useEffectQuery(...))`.
  An `@try` block must be a component's single output; inside a fragment it
  loops as well.
- The runtime is a host service, not a module. `UiPlatform`
  (`packages/ui/ui-platform/src/services/ui-platform.ts`) is the contract: how
  a runtime renders a page and serves its server actions. `RippleUiPlatform.layer`
  (`packages/ui/ui-platform-ripple/src/services/ripple-ui-platform.ts`)
  provides it beside the HTTP server's layer, and `UiModule` reads it through
  `serviceKey`, as `HttpModule` reads `HttpServer`. The module path (a renderer
  adapter registered by `@UseUi`) was tried and set aside: a runtime needs no
  lifecycle or injection, and a module for it only moved the registration.
- A server function is a `module server` export whose client stub posts a
  devalue body to `/_$_ripple_rpc_$_/<hash>`, the hash of the root-relative
  file path and the function name. The browser entry
  (`packages/ui/ui-platform-ripple/src/client/track-ui-page.ts`) routes that
  call to the platform's route `/_$_efkit_ui_$_/actions/<hash>` and tags it
  with the page in the `x-efkit-page` header. `UiActionsHandler`
  (`packages/ui/ui-platform/src/services/ui-actions-handler.ts`) is registered
  by `@UseUi` beside the pages, refuses a cross-origin POST as Waku's request
  handler does, and hands the call to the runtime's `call`, which indexes the
  declared functions with `build_rpc_lookup` and runs each in the environment
  of the named page through `UiServer.scope`.
- The browser entry (`@efkit/ui-platform-ripple/client`) reads the payload
  the server wrote into `packages/ui/ui-platform/src/lib/ui-document.ts`,
  builds one environment from the application's Layer, and mounts or
  hydrates the matching page. Ripple adopts the server's markup when the
  document markers match.
- Unmounting aborts a `trackAsync` query, which interrupts its Effect, so
  the resource the query acquired is released.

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

| Gate                                               | Proof                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. A native component consumes Effect from a Layer | `packages/ui/ui-platform-ripple/test/client/mount.test.ts`: resolves an Effect service, runs an Effect from an event handler repeatedly, renders the result.                                                                                                                                                                                                                                      |
| 2. Module visibility through `createApplication`   | `packages/ui/ui-platform/test/ui.test.ts` and `packages/ui/ui-platform-ripple/test/server/pages.test.ts`: a page reads its module's services; a page whose `load()` reads a service its module cannot see fails with 500.                                                                                                                                                                         |
| 3. Layouts, parent paths and the `load()` chain    | `pages.test.ts`: nests a page under its parent's route and layout, each `load()` in its module; the payload carries the route, params and data.                                                                                                                                                                                                                                                   |
| 4. Queries, callbacks and server actions           | `mount.test.ts`: a failing query shows its catch branch, an unmounted query is aborted and releases its resource, concurrent queries stay isolated, one environment serves repeated work. `packages/ui/ui-platform-ripple/test/server/actions.test.ts`: a server function runs in the page's environment and reuses the application's service; one from a page that cannot see the service fails. |
| 5. Concurrent SSR and mixed API and pages          | `packages/ui/ui-platform-ripple/test/server/isolation.test.ts`: concurrent requests keep their own request-lifetime values, released on success, failure and abandonment; API handlers and pages run in one application.                                                                                                                                                                          |
| Hydration                                          | `packages/ui/ui-platform-ripple/test/server/hydration.test.ts` and `packages/ui/ui-platform-ripple/test/client/hydrate.test.ts`: the server document hydrates, reuses its query result and takes over its events, or mounts without server markup.                                                                                                                                                |
| 6. The `@efkit/vite` plugin                        | Not proven; step 2 below.                                                                                                                                                                                                                                                                                                                                                                         |

`pnpm vitest run packages/ui` runs the thirty tests.

## Steps

1. **Keep the foundation.** `packages/ui/ui-platform` and
   `packages/ui/ui-platform-ripple` stay as the first two packages: the
   platform holds the decorators, the route tree, the page pipeline and the
   renderer contract; the Ripple package holds the renderer, the server
   functions and the client entry. Review the public surface in
   `packages/ui/ui-platform/src/index.ts` and
   `packages/ui/ui-platform-ripple/src/index.ts` before the first release.

2. **Build `@efkit/vite`.** A Vite plugin that runs Ripple's compiler through
   `@ripple-ts/vite-plugin` and Efkit's compiler through the same transform
   `pnpm build` uses, so `.tsrx` pages keep their `serviceKey` bindings in
   the browser bundle. Prove it with the hydration fixture served by Vite's
   dev server, then with a production build: the client entry and the server
   bundle come from one build.

3. **Discover pages by path.** Let `pages` take a string and resolve it with
   Vite's `import.meta.glob`, so `@UseUi({ pages: "./pages" })` lists no
   module by hand. The glob runs in the Vite transform; the decorator keeps
   receiving an array.

4. **Run the application.** The server entry provides the host layers, the
   HTTP server's and `RippleUiPlatform.layer`, around `createApplication`.
   Evaluate `effect/Runtime` (`makeRunMain`) for `runMain`, as the adoption
   tracker plans, and `@ripple-ts/adapter` for Bun. The build indexes the
   server functions the layer takes; the dev server and the built assets are
   host layers too.

5. **Document the integration.** The documentation's UI section, its own
   navigation entry as Extensions is, describes the decorators, the lifecycle
   boundaries proven above and the limitations below; `packages.md` and
   `architecture.md` already list the packages under the `ui` band.

6. **Close.** Delete this plan when the item ships, update the roadmap and
   its mirror, #70, in the same change.

## Not proven

- The Vite plugin, the asset pipeline and page discovery by path (steps 2 and
  3).
- Streaming SSR: `render` returns a whole document.
- Bun: the server functions use `@ripple-ts/adapter-node`'s hash and async
  context; `@ripple-ts/adapter` defines the primitives Bun needs.
- `runMain` on `effect/Runtime`.
- A `load()` Effect reads the application's Effect context, not the page's.
  Class providers are page-scoped through the container view; an Effect key a
  page module registers in a hook is not projected into its `load()`. The
  event bus's owned dispatch projects it, and is the mechanism to reach for
  if a page needs one.
- A class service is read in the outer generator of a `load()` or a server
  function. A nested generator runs through `invoke`, with no module view.
