---
title: Server and browser
description: How a page renders on the server, hydrates in the browser, and calls server actions.
---

An Efkit UI page is rendered on the server and then **hydrated** in the
browser: the browser adopts the server's markup instead of drawing it again,
and the page's event handlers start working.

## What a request does

For a page request, Efkit finds the page and its path-matched layouts,
executes their `load()` methods and slots, then asks the host-provided
`UiPlatform` to render the resulting view. The document contains:

- The renderer's HTML and styles, and the layouts' `<head>`.
- A root element for the UI.
- A JSON payload with the route, parameters, loaded data, and page context.

The current Ripple runtime returns the whole document; it does not stream
HTML.

## Hydration

`@efkit/vite` generates the browser entry, so an application has no client
file to write. It is the browser's counterpart of `src/main.ts`: the host
provides the runtime and a program runs on it.

```ts
import { AppModule } from "/src/app.ts";
import { RippleBrowser } from "@efkit/ui-platform-ripple/client";
import { Effect } from "effect";

Effect.runFork(RippleBrowser.mount(AppModule).pipe(Effect.provide(RippleBrowser.layer())));
```

`RippleBrowser.layer()` is the host: it finds the element the server rendered
the page into and provides the browser's services. `RippleBrowser.mount`
reads the server's payload, builds the page's components for the browser,
hydrates the element, and routes [server action](#server-actions) calls to
the platform, tagged with the current page. It runs until it is interrupted,
and interrupting it unmounts the page and releases the services' resources.
`BrowserRuntime.runMain`, from `@effect/platform-browser`, reports a failure of
the program and interrupts it when the document is discarded, as
`NodeRuntime.runMain` does for the server; a page restored from the browser's
back-forward cache is not interrupted.

When the browser needs services of its own, write the entry yourself, name
it in the plugin's `client` option, import your stylesheets there, and give the
host an Effect Layer:

```ts
import { RippleBrowser } from "@efkit/ui-platform-ripple/client";
import { Effect, Layer } from "effect";
import { Analytics } from "./analytics.js";
import { AppModule } from "./app.js";

const host = RippleBrowser.layer({ services: Layer.succeed(Analytics, new Analytics()) });

Effect.runFork(RippleBrowser.mount(AppModule).pipe(Effect.provide(host)));
```

`RippleBrowser.layer({ target })` hydrates another element than the UI's root.

### Client functions

`useEffectCallback` runs an event handler's work in the page's environment.
In the browser that environment is that Layer:

```ts
import { track } from "ripple";
import { useEffectCallback } from "@efkit/ui-platform-ripple";

export function Clicks() @{
  const clicks = track(0);
  const click = useEffectCallback(function* () {
    clicks.value = clicks.value + 1;
  });
  <button onClick={() => click()}>{`Clicked ${clicks.value} times`}</button>
}
```

The callback may return an Effect, a generator, a promise or a value.
`useEffectQuery` does the same for a `trackAsync` query, and unmounting the
component interrupts it.

## Server actions

A **server action** is a function that runs on the server and that a
component calls like any other. Put it in a module whose first statement is
`"use server"`, and name the file `*.action.ts` or `*.actions.ts`:

```ts
"use server";

import { serviceKey } from "@efkit/core";
import { CounterService } from "./counter-service";

export function* bump(delta: number) {
  const counter = yield* serviceKey(CounterService);
  return counter.bump(delta);
}
```

Call it from a component's callback or query, with `yield*`:

```ts
import { track } from "ripple";
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { bump } from "./bump.action";

export function CounterButton({ data }) @{
  const count = track(data);
  const increment = useEffectCallback(function* () {
    count.value = yield* bump(1);
  });
  <button onClick={() => increment()}>{count.value}</button>
}
```

On the server the call is a direct call. In the browser the build replaces
the module with a call to the platform's route: the function's body, and
everything the module imports, stay on the server. The `yield*` form works
on both sides, because the browser's call is an Effect.

How it works:

- The plugin finds the action modules, registers them with the runtime, and
  gives each exported function the id Ripple's runtime derives from its path
  and name. You add nothing to `main.ts`.
- An action runs in the module scope of the page the browser is on, so it
  reads the services that page's module can see. Read a class service in the
  action's outer generator, as above.
- An action module exports named functions only; a default export, `export *`
  and re-exports are errors, and so is a `"use server"` file with another
  name.
- Arguments and results travel with `devalue`, so they may be anything it
  serializes, which includes dates, maps and sets, but not functions.
- The route accepts same-origin POST requests only. This is not
  authentication or authorization: validate input and enforce your
  application's access policy before performing a mutation. The page header
  used for module visibility comes from the request and is not an identity.

### Inline server functions

A function in a component whose body starts with `"use server"` stays on the
server too, and the browser calls it as an action:

```ts
import { serviceKey } from "@efkit/core";
import { useEffectCallback } from "@efkit/ui-platform-ripple";
import { CounterService } from "../services/counter.service";

export function Counter() @{
  const double = useEffectCallback(function* () {
    "use server";
    const counter = yield* serviceKey(CounterService);
    return counter.bump(counter.value);
  });
  <button onClick={() => double()}>Double</button>
}
```

The browser module keeps a call in place of the body and drops the imports
only the body used, so `CounterService` never reaches the browser. The body
runs on the server and cannot read the component's variables, such as a
tracked `count`: pass them as arguments instead, and the build reports an
error naming the variable it finds. The function must be a function
expression.

A component can also declare server functions with Ripple's `module server`
block and `import { fn } from server`. The plugin registers those too. An
application that builds its own pipeline passes functions to
`RippleUiPlatform.layer({ serverFunctions })` or calls
`registerServerFunctions` before providing the runtime.

## Navigation

Links are full page loads. The low-level `uiRoute(initialView)` proof can
replace a `UiView`: layouts shared at the same depth stay mounted, with their
state and queries, and the changing page is replaced. This is not yet a
complete application router: it has no generated typed router, no automatic
browser navigation, and no layout-data refresh on navigation. Hydration into
`uiRoute` is not proven. The
[navigation test](https://github.com/efkit-ts/efkit/blob/next/packages/ui/ui-platform-ripple/test/client/navigation.test.ts)
exercises the lower-level behavior.

## Testing

Run the existing proofs and the example from a checkout:

```sh
pnpm vitest run packages/ui examples/example-ui
pnpm test:integration
```

The unit tests cover page and layout loading, slot data, service visibility,
server actions, concurrent requests, and browser-like mounting. The
integration test runs `vite build` and `vite` over the example and calls
the built and the proxied application. The example's page tests serve
requests in process rather than binding a socket.
