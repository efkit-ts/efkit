# @efkit/ui-platform

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform/alpha)](https://www.npmjs.com/package/@efkit/ui-platform)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform)

`@efkit/ui-platform` makes a module a page or a layout and serves it over
HTTP. It is runtime-agnostic: the host provides the component runtime, such as
`RippleUiPlatform.layer` from `@efkit/ui-platform-ripple`, beside the HTTP
server's layer, and `@UseUi` reads it as `UseHttp` reads `HttpServer`. The
package is a proof of concept.

A page declares its component, its route and the layout and parent it nests
in, and takes `@UseLayer` and `@UseModule` like any module. Its optional
`load()` runs on the server before the render and reads through the page's own
visibility. `@UseUi`, applied once to the root module, registers every page
with one `@Get` handler through a single `UseHttp`.

```ts
import { Module, UseModule, serviceKey } from "@efkit/core";
import { Layout, Page, UseUi, type UiPageModule } from "@efkit/ui-platform";

@Layout(AppLayout)
class AppLayoutModule {}

@Page(DashboardPage, { path: "/dashboard", layout: AppLayoutModule })
@UseModule(DashboardApiModule)
class DashboardModule implements UiPageModule<string> {
  *load() {
    const dashboard = yield* serviceKey(DashboardService);
    return dashboard.title();
  }
}

@Module()
@UseModule(DashboardModule)
@UseUi({ path: "/", pages: [DashboardModule] })
class AppModule {}
```

A page can name a `parent` page: its path extends the parent's route, the
parent's `load()` runs first, and its result is the first entry of `parents`.
`load()` receives `{ path, params, request, parents }`.

## Runtime

- `UiModule` is global. It builds `UiServer` at startup from the pages
  `@UseUi` mounted, through the `UiPlatform` the host provides; startup fails
  when nothing provides one.
- Each page route is a `UiRouteHandler` whose work is the page pipeline: the
  parents' `load()`, the page's `load()`, the layouts, the render, and the
  document with its hydration payload.
- `UiActionsHandler` serves the runtime's server actions at
  `/_$_efkit_ui_$_/actions/<hash>`, beside the pages: a same-origin POST, run
  in the environment of the page the browser names.
- A `load()` that reads a service its module cannot see, or that fails, fails
  the request as HTTP does.
