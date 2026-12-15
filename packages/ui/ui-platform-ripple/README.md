# @efkit/ui-platform-ripple

[![npm](https://img.shields.io/npm/v/@efkit/ui-platform-ripple/alpha)](https://www.npmjs.com/package/@efkit/ui-platform-ripple)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/ui/ui-platform-ripple)

`@efkit/ui-platform-ripple` renders [Ripple](https://ripple-ts.com) `.tsrx`
components for `@efkit/ui-platform`: it server-renders a page, serves Ripple's
server functions over HTTP and hydrates the page in the browser. The package is
a proof of concept.

Import the platform module from the application. It is global: it provides the
renderer every page route reads, and serves the server functions it is
configured with.

```ts
import { Module } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";

@Module()
@UseUi({ path: "/", routes: [AppLayoutModule, DashboardModule] })
class AppModule {}
```

The server entry provides the runtime beside the HTTP server's layer, as it
provides `HttpServer` for `UseHttp`:

```ts
import { createApplication } from "@efkit/app";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import * as actions from "./counter.tsrx";
import { NodeRuntime } from "@effect/platform-node";
import { Effect } from "effect";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide([
      NodeServices.layer,
      NodeHttpServer.layer(createServer(...)),
      RippleUiPlatform.layer({ serverFunctions: { "/src/counter.tsrx": actions._$_server_$_ } }),
    ]),
  ),
);
```

## Components

A component is native to Ripple and reaches the page's services through two
hooks. `useEffectQuery` returns the compute for `trackAsync`, which the
component calls itself inside an `@try` block so Ripple stamps it:

```tsrx
import { serviceKey } from "@efkit/core";
import { trackAsync } from "ripple";
import { useEffectQuery } from "@efkit/ui-platform-ripple";

export function Status() @{
	@try {
		const status = trackAsync(
			useEffectQuery(function* () {
				const dashboard = yield* serviceKey(DashboardService);
				return dashboard.status();
			}),
		);
		<p>{status.value}</p>
	} @pending {
		<p>pending</p>
	}
}
```

`useEffectCallback` returns an event handler that runs an Effect or generator
in the page's environment. Unmounting a component aborts its queries, which
releases what they acquired.

## Server functions

A server function is a `module server` export. The browser entry routes the
call to the UI platform's route and tags it with the page the browser is on;
the platform serves each call in that page's environment, so it sees the page's
services and no other module's, and refuses a cross-origin call. Pass the
`_$_server_$_` export of each module, keyed by its root-relative path, to
`RippleUiPlatform.layer`.

## Browser entry

`@efkit/ui-platform-ripple/client` exports `mountUi`: it reads the payload the
server wrote into the document and mounts or hydrates the page the browser is
on, with one environment built from a Layer. `uiRoute` renders a view the
client can change: a navigation keeps the layouts it shares mounted, with
their state and queries, and swaps the page.

```ts
import { mountUi } from "@efkit/ui-platform-ripple/client";
import { Layer } from "effect";
import { hydrate } from "ripple";

const unmount = await mountUi(
  AppModule,
  { target: document.getElementById("root")!, layer: Layer.succeed(Greeter, greeter) },
  hydrate,
);
```

`trackUiPage` patches `fetch` to route Ripple's server-function calls to the
platform's route and tag them with the current page; call it before mounting.
