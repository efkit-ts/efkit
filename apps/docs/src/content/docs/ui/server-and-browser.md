---
title: Server and browser
description: Understand server rendering, server functions, and the browser proof of concept.
---

Efkit UI currently renders a complete HTML document on the server. It also
has lower-level Ripple APIs for server functions and browser mounting. This
page distinguishes the running server example from the browser proofs.

## What a request does

For a page request, Efkit finds the page and its path-matched layouts,
executes their `load()` methods and slots, then asks the host-provided
`UiPlatform` to render the resulting view. The document contains:

- The renderer's HTML and styles.
- A root element for the UI.
- A JSON payload with the route, parameters, loaded data, and page context.

The current Ripple runtime returns the whole document; it does not stream
HTML. The [example application](/ui/getting-started/#try-the-complete-example)
ends here: navigation uses ordinary links and full page loads.

## Server functions in Ripple

Ripple supports `module server` functions. This component follows the
server-function proof:

```ts
import { track } from "ripple";
import { useEffectCallback } from "@efkit/ui-platform-ripple";

module server {
  import { serviceKey } from "@efkit/core";
  import { CounterService } from "./counter-service";

  export function* bump(delta) {
    const counter = yield* serviceKey(CounterService);
    return counter.bump(delta);
  }
}

import { bump } from server;

export function CounterButton({ data }) @{
  const count = track(data);
  const increment = useEffectCallback(function* () {
    count.value = yield* bump(1);
  });
  <button onClick={() => increment()}>{count.value}</button>
}
```

The page hosting this component must be able to see `CounterService`. Read
class services in the server function's outer generator. On the server,
Ripple can call a server function directly; a browser call is routed to an
Efkit UI POST endpoint.

Register each source module's `_$_server_$_` export when providing the
runtime. The key is the root-relative source path used by Ripple's compiler:

```ts
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import * as counter from "./counter.tsrx";

const ui = RippleUiPlatform.layer({
  serverFunctions: { "/src/counter.tsrx": counter._$_server_$_ },
});
```

Provide `ui` beside the HTTP server layer at the application host. The
[server-function test](https://github.com/efkit-ts/efkit/blob/main/packages/ui/ui-platform-ripple/test/server/actions.test.ts)
shows the page, service, registration, and requests together.

The endpoint rejects requests marked cross-site or with a different origin.
This is not authentication or authorization: validate input and enforce
your application's access policy before performing a mutation. The page
header used for module visibility comes from the request and is not an
identity.

## Browser mounting

`@efkit/ui-platform-ripple/client` exposes `mountUi`. It reads the server
payload and mounts a page with a browser-provided Effect Layer. Passing
Ripple's `hydrate` function adopts matching server markup; omitting it
mounts into an empty root.

The [hydration test](https://github.com/efkit-ts/efkit/blob/main/packages/ui/ui-platform-ripple/test/client/hydrate.test.ts)
shows both forms. It uses a browser-like test environment, not the
getting-started application's server-only setup.

For server functions, `trackUiPage()` rewrites Ripple's RPC fetches to the
Efkit UI endpoint and tags them with the current page. Call it before the
browser makes those calls; its return value restores the previous `fetch`.

The client entry must be built and delivered by the application. The current
proof does not provide an end-to-end browser bundling and hydration setup.
Do not add `mountUi` to the server-only example and expect event handlers to
start working without that entry.

## Navigation

The low-level `uiRoute(initialView)` proof can replace a `UiView`. Layouts
shared at the same depth stay mounted, with their state and queries; the
changing page is replaced. A retained layout keeps the props from the view
that mounted it.

This is not yet a complete application router: the proof does not provide a
generated typed router, automatic browser navigation, or layout-data refresh
on navigation. Hydration into `uiRoute` is not proven. The
[navigation test](https://github.com/efkit-ts/efkit/blob/main/packages/ui/ui-platform-ripple/test/client/navigation.test.ts)
exercises the lower-level behavior.

## Testing

Run the existing proof and example from a checkout:

```sh
pnpm vitest run packages/ui examples/example-ui
```

The tests cover page and layout loading, slot data, service visibility,
server functions, concurrent requests, and browser-like mounting. The
example's tests serve requests in process rather than binding a socket.
