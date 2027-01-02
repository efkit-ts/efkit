# @efkit/ui-platform

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform/alpha)](https://www.npmjs.com/package/@efkit/ui-platform)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform)

Efkit UI gives pages, layouts, and slots routes, data, and module-scoped
services. `@efkit/ui-platform` owns the renderer-independent declarations;
the application host provides a component runtime, Ripple or React.

```ts
import { Module, UseModule } from "@efkit/core";
import { Page, UseUi } from "@efkit/ui-platform";
import { Home } from "./home.tsrx";

@Page(Home, "/")
export class HomePage {}

@Module()
@UseUi("/", { routes: [HomePage] })
export class SiteModule {}

@Module()
@UseModule(SiteModule)
export class AppModule {}
```

`@Page` pairs a component and a route; `@Page(C, { path, asSlot: "name" })` renders
the page as the slot of that name of a page or layout that lists it in `slots`; adding
`behind: "shown"` renders it over the page the browser shows rather than its route's prefix page. `@Layout` wraps pages under a static
path, and `@Slot` supplies content hosted by a page or layout. Each is a plain
handler class with an optional server-side `handle()`; the component receives its
result as `data`, and `cancel()` inside `handle()` stops the render with a 204.
A class that provides a slot has a static `slot()` that returns its name: declare it once
with `declare static slot: () => string;` and list `Provider.slot()` in `slots`, so a typo does
not compile.
`@Page(C, { path, head })` gives the document its title, meta and link tags; `head` is an object
or a function of the component's props, written by the server and replaced on each navigation.
`@UseUi(prefix, { routes, actions, headers })` goes on each module that
owns pages: it mounts them under `prefix` with HTTP, with `headers` as that `UseHttp`'s
response headers, and every handler runs in that module's scope. The module provides its services with `@UseLayer`, and `handle()`
reads them, so they stay on the server: the browser build removes the `handle()` of
every `@Page`, `@Layout`, `@Slot` and `@Action` class, with the imports only it used. The root module only imports those modules with `@UseModule` and
declares `@ErrorPage(Component, matcher?)`, which renders a
failure (a status, `"4xx"`/`"5xx"`, an error class, or any) inside the matching layouts.
An action is a class made with `Schema.TaggedClass`, shared by the browser and the server;
its tag is its name. A component calls it with `useDispatcher` from
`@efkit/ui-platform-ripple` or `@efkit/ui-platform-react/hydration`, the way it reaches the server. The `@Action(Class)` handler
(the dispatcher's decorator from `@efkit/events`, re-exported here) listed in `actions` runs
on the server as an event of its module, with the class's Schema
decoding the input into `payload`, and may call `refresh()` to show the page again.

The host provides `RippleUiPlatform.layer()` from
`@efkit/ui-platform-ripple`, or `ReactUiPlatform.layer()` from
`@efkit/ui-platform-react`, alongside an Effect HTTP server layer. See the
[Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui)
for setup, props, route composition, services, and current browser boundaries.
The [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-ripple)
is runnable from the repository with `pnpm example:ui-ripple`, and
[its React copy](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui-react)
with `pnpm example:ui-react`.
