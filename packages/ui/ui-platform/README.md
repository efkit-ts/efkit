# @efkit/ui-platform

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform/alpha)](https://www.npmjs.com/package/@efkit/ui-platform)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform)

`@efkit/ui-platform` makes a module a page, a layout or a slot and serves the
pages over HTTP. It is runtime-agnostic: the host provides the component
runtime, such as `RippleUiPlatform.layer` from `@efkit/ui-platform-ripple`,
beside the HTTP server's layer, and `@UseUi` reads it as `UseHttp` reads
`HttpServer`. The package is a proof of concept.

Routing is flat and the path decides; composition is declared by the host. A
page declares its component, its absolute route and its slots; a layout is a
shell over a route prefix; a slot is an island its host renders. Each takes
`@UseLayer` and `@UseModule` like any module, and an optional `load()` runs on
the server before the render. `@UseUi`, applied once to the root module,
serves every page with one `@Get` handler through a single `UseHttp`.

```ts
import { Module, UseModule, serviceKey } from "@efkit/core";
import { Layout, Page, Slot, UseUi, type UiPageModule } from "@efkit/ui-platform";

@Layout(AppLayout, "/")
class AppLayoutModule {}

@Slot(Trending)
class TrendingSlot implements UiSlotModule<Trending> {
  *load() {
    /* the island's data */
  }
}

@Page(DashboardPage, { path: "/dashboard", slots: [TrendingSlot] })
@UseModule(DashboardApiModule)
class DashboardModule implements UiPageModule<string> {
  *load() {
    const dashboard = yield* serviceKey(DashboardService);
    return dashboard.title();
  }
}

@Module()
@UseModule(DashboardModule)
@UseUi({ path: "/", routes: [AppLayoutModule, DashboardModule] })
class AppModule {}
```

:name`is a route param and`:name?`an optional one, so a page can cover a
list and the detail shown over it. A layout wraps every page under its path;`{ path, exact: true }`wraps only the pages whose route is that path. Components are typed with`PageProps<Data, Slots, Parents>`, `LayoutProps`and`SlotProps`.

## Runtime

- `UiModule` is global. It builds `UiServer` at startup from the routes
  `@UseUi` mounted, through the `UiPlatform` the host provides; startup fails
  when nothing provides one.
- Every page, its layout chain and its slots are resolved once, by the first
  request; a request then only reads.
- Each page route is a `UiRouteHandler` whose work is the page pipeline: the
  layouts' `load()`, outermost first, the page's `load()`, the slots', the
  render, and the document with its hydration payload.
- `UiActionsHandler` serves the runtime's server actions at
  `/_$_efkit_ui_$_/actions/<hash>`, beside the pages: a same-origin POST, run
  in the environment of the page the browser names.
- A `load()` that reads a service its module cannot see, or that fails, fails
  the request as HTTP does.
