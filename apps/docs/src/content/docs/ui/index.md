---
title: UI
description: Serve pages, layouts and slots as modules, rendered by Ripple.
---

`@efkit/ui-platform` turns a module into a page, a layout or a slot and serves
the pages over HTTP; the host provides the component runtime beside its HTTP
server.
`@efkit/ui-platform-ripple` is the first runtime: it server-renders `.tsrx`
components, serves Ripple's server functions and hydrates the page in the
browser. The packages are a proof of concept for the moment: the Vite plugin,
page discovery by path and `runMain` are still to come.

## Pages, layouts and slots

Routing is flat and the path decides; composition is declared by the host. A
page has a URL, a layout is a shell over a route prefix, and a slot is an
island its host renders. `@UseUi`, applied once to the root module, serves
every page with HTTP:

```ts
import { Module, UseModule, serviceKey } from "@efkit/core";
import {
  Layout,
  Page,
  Slot,
  UseUi,
  type UiPageModule,
  type UiSlotModule,
} from "@efkit/ui-platform";
import { UserLayout, UserList, UserDetail } from "./pages/users.tsrx";

@Layout(AppLayout, "/") // every page renders inside it
class AppLayoutModule {}

@Layout(UserLayout, "/users") // the pages under /users render inside it
class UserLayoutModule implements UiPageModule<UsersData> {
  *load() {
    /* the section's shared data */
  }
}

@Slot(UserDetail) // an island, with its own load()
class UserDetailSlot implements UiSlotModule<User> {
  *load({ params }) {
    /* the user the route names */
  }
}

@Page(UserList, { path: "/users/:id?", slots: [UserDetailSlot] })
@UseModule(UsersApiModule)
class UsersPage implements UiPageModule<User[]> {
  *load() {
    /* the list */
  }
}

@Module()
@UseModule(UsersApiModule)
@UseUi({ path: "/", routes: [AppLayoutModule, UserLayoutModule, UsersPage] })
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

- `@Page(Component, "/path")` or `@Page(Component, { path, slots })` serves a
  route. `:name` is a param and `:name?` an optional one, so one page can
  cover `/users` and `/users/42`: the list, with the detail over it.
- `@Layout(Component, "/prefix")` is a shell over a route prefix. A page
  renders inside every layout whose path is a prefix of its route, outermost
  first; layouts and pages do not import each other. `{ path, exact: true }`
  wraps only the pages whose route is that path, trailing optional params
  aside: a shell for one page, or for a page and its optional variants.
- `@Slot(Component)` is an island. Its host (a page or a layout) lists it in
  `slots` and renders `slots.UserDetailSlot` where it wants it; the slot's
  `load()` and services are its own, and it is shown only where the host is.
- `load()` is an optional generator method on any of the three. It runs on the
  server, outermost layout first, then the page, then the slots, and what it
  returns is rendered and serialized into the document for hydration. A
  `load()` reads through its module's own visibility: a service the module
  cannot see fails the request.
- Components are typed with `PageProps<Data, Slots, Parents>`
  (`{ params, data, parents, context, slots }`), `LayoutProps` (which adds
  `children`) and `SlotProps` (`{ data, params }`); `context` is the request's
  URL and query, the same on the server and in the browser.
- `@UseUi({ path, routes })` lists the pages and layouts flat, and registers
  one `@Get` handler per page through a single `UseHttp`, so pages and API
  handlers share one application, one router and its 404 and error handling.

```tsrx
export function UserList({ data, params, slots }) @{
	<ul>
		@for (const user of data; key user.id) {
			<li><a href={`/users/${user.id}`}>{user.name}</a></li>
		}
	</ul>
	@if (params.id) {
		<div class="modal">{slots.UserDetailSlot}</div>
	}
}
```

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

## Client navigation

`uiRoute` keeps the layouts a navigation shares mounted, with their state and
their queries, and swaps only the page:

```ts
import { uiRoute } from "@efkit/ui-platform-ripple/client";

const route = uiRoute(view);
mount(route.root(), { target });
route.set(nextView); // the shared layouts stay; the page, and what differs below them, swaps
```

Leaving a page aborts its queries, which releases what they acquired.

## Limits

- A `load()` reads class providers through its module; an Effect key a module
  registers in a hook is not projected into `load()`.
- Read a class service in the outer generator of a `load()` or a server
  function; a nested generator runs without the module's view.
- A slot's `load()` runs for its host on every request, including one where
  the host hides the slot; a slot whose load is expensive returns early when
  its gating param is absent.
- A shared layout keeps the props of the view that mounted it; refreshing a
  layout's data on navigation is not there yet, and hydrating into a client
  route is not proven: the proof mounts without server markup.
