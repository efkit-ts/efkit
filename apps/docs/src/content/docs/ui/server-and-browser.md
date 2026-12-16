---
title: Server and browser
description: How a page renders on the server, hydrates in the browser, and calls server actions.
---

An Efkit UI page is rendered on the server and then **hydrated** in the
browser: the browser adopts the server's markup instead of drawing it again,
and the page's event handlers start working.

## What a request does

For a page request, Efkit finds the page and its path-matched layouts,
executes their `load()` methods and the loads of the active slots, then asks the
host-provided `UiPlatform` to render the resulting view. The document contains:

- The renderer's HTML and styles, and the layouts' `<head>`.
- A root element for the UI.
- A JSON payload with the route, parameters, loaded data, and page context.

By default the document is sent once every `@try` block has settled. Pass
`streaming: true` to the platform and the page streams:

```ts
RippleUiPlatform.layer({ streaming: true });
```

The shell, with each pending block's fallback, is sent as soon as it is built;
a block still waiting on a query follows in a later chunk when it settles, and
swaps itself in without the application's JavaScript. A component that throws
while the shell is built still gets the error page and its status, because
nothing has been sent yet. A request the client abandons stops the render and
releases the request's values.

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
`"use server"`. The plugin finds action modules by that directive, so the file
can be called anything and live anywhere in the project:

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

### Showing the page again with the answer

After an action changed what the page shows, call `requestRefresh()` from
`@efkit/ui-platform` inside the action. The browser then shows the page again
before the call settles, so the page and the value the caller receives agree, and
an optimistic value is not dropped in between:

```ts
"use server";

import { requestRefresh } from "@efkit/ui-platform";

export function* addItem(id: string) {
  // …change the cart…
  requestRefresh();
}
```

The page is fetched after the action answers, so this is one extra request that
the caller waits for, not a second call the author writes. `requestRefresh()`
throws when it is not called while an action runs.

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

### Streams

A server action can return an Effect `Stream`. The browser reads each element
as the server produces it, so a page can follow data that changes. Return the
stream from the action; the server runs it with the services of the page the
call came from, and stops it when the page goes away:

```ts
"use server";

import { serviceKey } from "@efkit/core";
import { VisitorsService } from "./visitors.service";

export function* visitors() {
  const service = yield* serviceKey(VisitorsService);
  return service.visits; // a Stream<number>, such as SubscriptionRef.changes
}
```

Follow it in a component with `useEffectStream`, inside a `@try` block as a
query is. Each element replaces the tracked value, and unmounting stops the
stream:

```ts
import { trackAsync } from "ripple";
import { useEffectStream } from "@efkit/ui-platform-ripple";
import { visitors } from "./visitors.actions";

export function Visitors() @{
  @try {
    const count = trackAsync(
      useEffectStream(function* () {
        return yield* visitors();
      }),
    );
    <p>{`Visit #${count.value}`}</p>
  } @pending {
    <p>Counting</p>
  }
}
```

The server renders the first element and the browser then follows the rest. On
the server the same call gives the `Stream` itself, so a service the page owns
(a `SubscriptionRef`, a `Queue`, a `PubSub`) is read where the component runs.
The elements and the stream's failures travel as the action's results do.
Importing `Stream` and `SubscriptionRef` from `effect` adds them to the browser
only where they are used.

## Navigation

The browser follows links of your own origin without a page load. A click on
an `<a href>` asks the server for the page's payload alone and renders the page
itself; the server runs the `load()` methods and does not render the page. The
payload has its own address, `payloadPath` followed by the page's (`/users/2?tab=a`
is `/_$_efkit_ui_$_/payload/users/2?tab=a`), so a cache never mistakes it for
the page. Every response of the UI, a page, a payload or an action, is sent with
`cache-control: private, no-store`.
The page is swapped in under the layouts it shares with
the page shown, which stay mounted with their state, and updates the address.
A page sets its own title with `<head>`. Back and forward do the same. The browser keeps what it handles
better: a link to another origin, `target`, `download`, `rel="external"`,
`data-efkit-reload`, a modified click, and a hash on the page already shown.
A path no page matches, an error response, or a failed fetch becomes a full
page load, so the server's error page is what the visitor sees. So does a
payload from a server whose routes, layouts or slots differ from the browser's,
as after a deploy while a tab stayed open: the payload carries the shape of the
server's plan and the browser compares it with its own.

When the pointer is over a link, or it has focus, the browser asks for the
payload of that address once. The next navigation to the address uses it, and it
is dropped after a few seconds or when the browser shows another page, so a
prefetched payload is never older than one navigation or a few seconds.

A `load()` can stop the render with `cancelRender()` from `@efkit/ui-platform`: a
document request is answered with `204`, and a navigation leaves the page and the
address as they are. Use it for a navigation that no longer matters or one that
opens a dialog instead:

```ts
import { cancelRender } from "@efkit/ui-platform";

@Page(Checkout, "/checkout")
export class CheckoutPage {
  *load({ request }: PageInput) {
    if (!signedIn(request)) {
      return cancelRender();
    }
    // …
  }
}
```

### What a navigation loads

A layout's `load()` runs on every navigation. A page's `load()` runs when the
page's route and query are not the ones the browser already holds data for. The
browser sends the pages it holds in an `x-efkit-have` header, and the server does
not load them again. So moving from `/users` to `/users/2` loads only
`/users/2`, and moving back loads nothing; `/users/2` to `/users/3` loads
`/users/3` alone. The list, its data and its state are not touched.

Data is held only for a page whose `load()` did not read the request or the
handler's context (`input.request` or `input.event`): such a load can answer
differently to the next request, so it runs every time. The held data is what the
last navigation loaded. A navigation after a server action shows it as it was,
and `router.refresh()` loads every page again.

For what must run every time, the browser also sends a validator of what it
holds, and the server leaves out data that is the same: a layout's data, or the
data of a page whose `load()` reads the request, is not sent again when it did not
change. The load still ran, so the data is as fresh as the request; only the bytes
are saved.

### What stays mounted

A component stays mounted while the route keeps its place: each layout, the page,
and a slot page, so long as it is the same component at that depth. A change to a
prop it reads, such as `params`, `data` or a layout's `data`, updates the part
of the component that reads it; its state and its queries stay. `/users/2` to
`/users/3` shows the other user in the same elements, and the same page on a new
query keeps its state.

Efkit's Ripple plugin makes this work for a component that destructures its
props, such as `function UserDetail({ data, params })`: each prop is read where it
is used. A component with a default value, a rest element, a nested pattern, or
a prop it assigns, shadows or uses as a component tag is left as written. Its
props are read once, so it starts again when they change. Reading `props.data`
works everywhere.

`useRouter` from `@efkit/ui-platform-ripple/router` reads and moves the page:

```ts
import { href, useRouter } from "@efkit/ui-platform-ripple/router";

export function Nav() @{
  const router = useRouter();
  <>
    <a href={href("/users/:id", { id: 7, tab: "posts" })}>Ada</a>
    <button onClick={() => router.navigate("/users")}>{router.url.pathname}</button>
  </>
}
```

`href`, `navigate` and `isCurrent` suggest the registered paths. A path's
`:id` is required, `:id?` is optional, and `*rest` takes the remaining segments.
`href` takes the path's parameters and the query in one object, as `urlcat` does:
a name the path takes fills the path, and the others make the query, so
`href("/users/:id", { id: 7, tab: "posts" })` is `/users/7?tab=posts`. A fragment
is its third argument, `{ hash: "top" }`. The router methods take `params` and
`query` apart, and a parameter wins over a query field of its name. They require
a `params` object for a registered path template, even when every parameter is
optional. They also accept an
`effect/ui` `Route` or its constructor:

```ts
router.navigate("/users/:id", { params: { id: 7 } });
router.navigate(AppRoute.Dashboard, { search: { range: "week" } }, { replace: true });
router.isCurrent("/users"); // the page is at /users or under it
router.isCurrent("/users", { exact: true }); // the page is at /users and not under it
router.isCurrent(AppRoute.routes.Dashboard); // the page's path matches the route
```

Registered paths check their parameters and query fields. For an `effect/ui`
route, path and query arguments are its encoded URL values; use its constructor
when the route's Schema should encode decoded values. An unknown address, such as
one read from storage, is accepted without route-specific checking. For an
unregistered path, `Route<"/unknown">` gives `params` and `search` the type `any`.
`isCurrent` is what a navigation link marks, and the root is current only at
itself: `aria-current={router.isCurrent("/users") ? "page" : undefined}`.
`exact: true` makes an address current only at itself, and a route current only
where its whole path matches.

Routes are registered once, by a file `@efkit/vite` writes. When the build or
`vite` starts, and when a file changes, it reads the files `@UseUi({ routes })`
finds and the route of each `@Page` (a path, the `path` of its options, or the
`effect/ui` Route it names and imports) and writes `src/routes.gen.ts`:

```ts
declare module "@efkit/ui-platform-ripple/router" {
  interface Register {
    readonly routes: readonly ["/", "/counter", "/users/:id?", typeof route0.routes.Dashboard];
  }
}
```

Commit it, as it is read by the editor and by `tsc` before anything runs. While
`vite` runs, saving a page file updates it and the editor follows. Without the dev
server, `efkit-routes` writes it from `vite.config.ts`, and `efkit-routes --check`
writes nothing and exits with 1 when it is out of date, for CI and hooks. The
scaffold adds `pnpm routes`. Then a
plain `useRouter()` is typed with no type argument: `router.route` is the union of
the registered routes, and checking `route.path` narrows `params` and `search`:

```ts
const { route } = useRouter();
if (route?.path === "/dashboard") {
  route.search.range; // "day" | "week" | "month", as the Route's Schemas decode it
} else if (route?.path === "/users/:id?") {
  route.params.id; // string | undefined, read from the path
}
```

It is generated because a glob or a RegExp does not tell TypeScript which files
match, and a decorator cannot add a type to its class. A route a page defines
inside its own file cannot be named from another file and is not registered.
`useRouter<typeof AppRoute.routes.Dashboard>()` or `useRouter<"/users/:id">()`
names one route directly.

`router.url` and `router.route` update when the page changes, so a component
that reads them re-renders. `router.route` is the page's route as declared, with
what it parsed from the address: `{ path: "/users/:id", pathname: "/users/42",
params: { id: "42" }, search: {} }`. For a page whose route is an `effect/ui`
`Route`, `params` and `search` are the types its Schemas decode, not raw text. The route is
`undefined` on an error page. The raw address is `router.url`, as in
`router.url.searchParams.get("tab")`. `navigate` resolves once the page has
changed. On the server `useRouter` reports the request and cannot move.

A navigation runs each layout's `load()` again, and the layout shows the new
data in place. `router.refresh()` does the same for the page the browser is on,
with no change of address: it loads every layout and page again, and each
component follows the new data in place. Use it after a server action changed
what a page or layout shows.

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
