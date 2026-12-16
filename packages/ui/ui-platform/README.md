# @efkit/ui-platform

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform/alpha)](https://www.npmjs.com/package/@efkit/ui-platform)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform)

Efkit UI gives pages, layouts, and slots routes, data, and module-scoped
services. `@efkit/ui-platform` owns the renderer-independent declarations;
the application host provides a component runtime. The packages are a proof
of concept, with Ripple as the current runtime.

```ts
import { Module } from "@efkit/core";
import { Page, UseUi } from "@efkit/ui-platform";
import { Home } from "./home.tsrx";

@Page(Home, "/")
class HomePage {}

@Module()
@UseUi({ routes: [HomePage] })
export class AppModule {}
```

`@Page` pairs a component and a route; `@Page(C, { path, asSlot: "name" })` renders
the page as the slot of that name of a page or layout that lists it in `slots`. `@Layout` wraps pages under a static
path, and `@Slot` supplies content hosted by a page or layout. Each can
define a server-side `load()`; the component receives its result as `data`.
`@UseUi` registers the page and layout modules with HTTP. `@ErrorPage(Component, matcher?)`
on the same class renders a failure (a status, `"4xx"`/`"5xx"`, an error class, or any) inside the matching layouts.

The host provides `RippleUiPlatform.layer()` from
`@efkit/ui-platform-ripple` alongside an Effect HTTP server layer. See the
[Efkit UI guide](https://github.com/efkit-ts/efkit/tree/next/apps/docs/src/content/docs/ui)
for setup, props, route composition, services, and current browser boundaries.
The [UI example](https://github.com/efkit-ts/efkit/tree/next/examples/example-ui)
is runnable from the repository with `pnpm example:ui`.
