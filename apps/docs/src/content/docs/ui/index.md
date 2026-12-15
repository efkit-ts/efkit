---
title: UI
description: Serve pages and layouts as modules, rendered by Ripple.
---

`@efkit/ui-platform` turns a module into a page or a layout and serves it
over HTTP; the host provides the component runtime beside its HTTP server.
`@efkit/ui-platform-ripple` is the first runtime: it server-renders `.tsrx`
components, serves Ripple's server functions and hydrates the page in the
browser. The packages are a proof of concept for the moment: the Vite plugin,
page discovery by path and `runMain` are still to come.

## Pages and layouts

A page or a layout is a module. It owns its component, its route and its
dependencies, and `@UseUi`, applied once to the root module, registers every
page with HTTP:

```ts
import { Module, UseModule, serviceKey } from "@efkit/core";
import { Layout, Page, UseUi, type UiPageInput, type UiPageModule } from "@efkit/ui-platform";
import { UserLayout, UserPage } from "./pages/users.tsrx";

@Layout(AppLayout)
class AppLayoutModule {}

@Page(UserLayout, "/users")
@UseModule(ServicesModule)
class UsersModule implements UiPageModule<string> {
  *load(input: UiPageInput) {
    const users = yield* serviceKey(UserService);
    return users.section(input.path);
  }
}

@Page(UserPage, { path: "/:id", parent: UsersModule, layout: AppLayoutModule })
@UseModule(ServicesModule)
class UserModule implements UiPageModule<string> {
  *load({ params, parents }) {
    return `${parents[0]}:${params.id}`;
  }
}

@Module()
@UseUi({ path: "/", pages: [UsersModule, UserModule] })
class AppModule {}
```

The server entry provides the component runtime beside the HTTP server's
layer, as it provides `HttpServer` for `UseHttp`:

```ts
import { createApplication } from "@efkit/app";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import * as actions from "./pages/counter.tsrx";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([
      NodeServices.layer,
      NodeHttpServer.layer(createServer()),
      RippleUiPlatform.layer({
        serverFunctions: { "/src/pages/counter.tsrx": actions._$_server_$_ },
      }),
    ]),
  ),
);
```

- `@Page(Component, path)` or `@Page(Component, { path, layout, parent })`
  declares a page. With a `parent`, the path extends the parent's route and
  the parent's `load()` runs first; its result is the first entry of `parents`.
- `@Layout(Component, { parent })` declares a shell; layouts nest through
  `parent`, and the page's `layout` is the innermost one.
- `load()` is an optional generator method. It runs on the server before the
  render, and what it returns is rendered and serialized into the document for
  hydration. A `load()` reads through its page's own visibility: a service the
  page's module cannot see fails the request.
- `@UseUi({ path, pages })` imports the pages and registers one `@Get` handler
  per page through a single `UseHttp`, so pages and API handlers share one
  application, one router and its 404 and error handling. Each page's route
  must sit under `path`.

## Components and effects

A component stays native to the renderer and reaches the module's services
through two hooks. Ripple's `@try` block gives suspense: `@pending` renders
until the query settles, `@catch` when it fails.

```ts
import { serviceKey } from "@efkit/core";
import { track, trackAsync } from "ripple";
import { useEffectQuery } from "@efkit/ui-platform-ripple";

export function DashboardStatus() @{
	@try {
		const status = trackAsync(
			useEffectQuery(function* () {
				const dashboard = yield* serviceKey(DashboardService);
				return dashboard.status();
			}),
		);
		<p class="status">{status.value}</p>
	} @pending {
		<p class="status">pending</p>
	} @catch (error) {
		<p class="status error">{error.message}</p>
	}
}
```

Ripple stamps each `trackAsync` call its compiler can see, so the component
makes that call and `useEffectQuery` returns the compute. Unmounting a
component aborts its queries, which releases what they acquired.

## Server functions

A server function is a `module server` export. On the server it is a direct
call; in the browser it posts to the hash Ripple gives it, tagged with the page
the browser is on. The UI platform serves those calls through one route of
its own, as a same-origin POST in the environment of the page named in the
request, so the call sees that page's services and no other module's.

```ts
import { serviceKey } from "@efkit/core";

module server {
	export function* bump(delta) {
		const counter = yield* serviceKey(CounterService);
		return counter.bump(delta);
	}
}

import { bump } from server;
```

Pass the `_$_server_$_` export of each `.tsrx` module with `module server` to
`RippleUiPlatform.layer({ serverFunctions })`, keyed by root-relative path.

## Browser entry

The server writes the page's route, params and data into the document. The
browser entry reads it and mounts or hydrates the matching page with one
environment built from a Layer:

```ts
import { uiRootId } from "@efkit/ui-platform";
import { mountUi } from "@efkit/ui-platform-ripple/client";
import { Layer } from "effect";
import { hydrate } from "ripple";
import { AppModule } from "./app";

mountUi(
  AppModule,
  { target: document.getElementById(uiRootId)!, layer: Layer.succeed(Greeter, greeter) },
  hydrate,
);
```

## Limits

- `load()` reads class providers through its page; an Effect key a page module
  registers in a hook is not projected into `load()`.
- Read a class service in the outer generator of a `load()` or a server
  function; a nested generator runs without the module's view.
