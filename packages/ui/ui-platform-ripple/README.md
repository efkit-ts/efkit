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
import { Module, UseModule } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { RipplePlatform } from "@efkit/ui-platform-ripple";
import * as actions from "./counter.tsrx";

@Module()
@UseModule(
  RipplePlatform.configure({ serverFunctions: { "/src/counter.tsrx": actions._$_server_$_ } }),
)
@UseUi({ path: "/", pages: [DashboardModule] })
class AppModule {}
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

A server function is a `module server` export. In the browser it posts to the
hash Ripple gives it, tagged with the page the browser is on; the platform
serves each call in that page's environment, so it sees the page's services and
no other module's. Pass the `_$_server_$_` export of each module, keyed by its
root-relative path, to `RipplePlatform.configure`.

## Browser entry

`@efkit/ui-platform-ripple/client` exports `mountUi`: it reads the payload the
server wrote into the document and mounts or hydrates the page the browser is
on, with one environment built from a Layer.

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

`trackUiPage` patches `fetch` to tag Ripple's server-function calls with the
current page; call it before mounting.
