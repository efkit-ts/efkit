---
title: Server and browser
description: How a page renders on the server, hydrates in the browser, and calls server actions.
---

An Efkit UI page is rendered on the server and then **hydrated** in the
browser: the browser adopts the server's markup instead of drawing it again,
and the page's event handlers start working.

## What a request does

For a page request, Efkit finds the page and its path-matched layouts,
executes their `handle()` methods and those of the active slots, then asks the
host-provided `UiPlatform` to render the resulting view. The document contains:

- The renderer's HTML and styles, and the layouts' `<head>`.
- A root element for the UI.
- A JSON payload with the route, parameters, loaded data, and page context.

By default the document is sent once the render has finished. Pass
`streaming: true` to the platform and the page streams:

```ts
RippleUiPlatform.layer({ streaming: true });
```

The shell is sent as soon as it is built. A component can wait for a
[server action](#server-actions) inside a `@try` block: the shell carries its
`@pending` branch, and the settled block follows in a later chunk.

```ts
function Owner() @{
  const whoAmI = useDispatcher(WhoAmI);
  @try {
    const user = trackAsync(() => {
      const abortController = new AbortController();
      return { promise: whoAmI(new WhoAmI({}), { signal: abortController.signal }), abortController };
    });
    <p>{user.value}</p>
  } @pending {
    <p>waiting</p>
  }
}
```

While the server renders, the call runs in process; in the browser it is a
request. A component that throws while the
shell is built still gets the error page and its status, because nothing has
been sent yet. A request the client abandons stops the render and releases the
request's values.

<div data-llms-full-only>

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
hydrates the element, and shows the page again when a [server action](#server-actions)
asked for it. It runs until it is interrupted,
and interrupting it unmounts the page and releases the services' resources.
`BrowserRuntime.runMain`, from `@effect/platform-browser`, reports a failure of
the program and interrupts it when the document is discarded, as
`NodeRuntime.runMain` does for the server; a page restored from the browser's
back-forward cache is not interrupted.

Code that only the browser runs, such as an analytics client or a formatter, is
plain JavaScript: a component imports it like any module. The browser build
leaves out what only the server uses: the `handle()` of pages, layouts, slots and
actions, the providers a module lists with `@UseLayer`, and the imports only they
used.

`RippleBrowser.layer({ target })` hydrates another element than the UI's root.

</div>

## Server actions

A **server action** is how a component changes something on the server. A
component manually dispatches an action on the server with `useDispatcher`: what
a component shows comes from its handler's `handle()`, as `data`, and a service a
handler reads never reaches the browser (see
[data and services](/ui/data-and-services/#services-stay-on-the-server)).

An action is an event, and the dispatcher is the events mechanism's [manual
dispatch](/fundamentals/events/#manual-dispatch): `@Action` is the dispatcher's
decorator from `@efkit/events`, which `@efkit/ui-platform` re-exports. `@UseUi`'s
`actions` register the handlers with `UseDispatcher`, and the server function the
Vite plugin compiles yields the `Dispatcher` and dispatches the action.

Define the action once, in a file that both the browser and the server import,
as a message class made with `Schema.TaggedClass`. Its tag is the action's name
and is unique in the application; its fields are the input. The `"~result"`
declaration types the answer, so the browser needs nothing of the handler:

```ts
import { Schema } from "effect";

export class FindUser extends Schema.TaggedClass<FindUser>()("users.find", {
  id: Schema.String,
}) {
  declare readonly "~result": { readonly name: string; readonly city: string };
}
```

The server side is a handler class marked `@Action(FindUser)`. Its `handle()`
receives an `ActionContext`, with the action, an instance of `FindUser` decoded
from the input, as `payload`. List the handler in the `actions` of the `@UseUi`
of the module it belongs to; the module provides the services the handler reads:

```ts
import type { ActionContext } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Action } from "@efkit/ui-platform";
import { UsersService } from "../services/users.service.js";
import { FindUser } from "./find-user.actions.js";

@Action(FindUser)
export class FindUserAction {
  *handle({ payload }: ActionContext<typeof FindUser>) {
    const users = yield* serviceKey(UsersService);
    const user = users.find(payload.id);
    if (!user) {
      throw new Error(`No user ${payload.id}`);
    }
    return { name: user.name, city: user.city };
  }
}

@Module()
@UseLayer(UsersService)
@UseUi("/users", { routes: "./{pages,layouts}/*.ts", actions: [FindUserAction] })
export class UsersModule {}
```

A component calls it with `useDispatcher` from `@efkit/ui-platform-ripple`:

```ts
import type { PageProps } from "@efkit/ui-platform";
import { useDispatcher } from "@efkit/ui-platform-ripple";
import { FindUser } from "../actions/find-user.actions";
import type { UserDto } from "./user.dto.js";

export function UserDetail({ data }: PageProps<UserDto>) @{
  const findUser = useDispatcher(FindUser);
  <button onClick={async () => { const found = await findUser(new FindUser({ id: data.id })); }}>Ask</button>
}
```

`useDispatcher(FindUser)` returns a plain function,
`(action, { signal }?) => Promise<result>`, where the result is the type the class
declares as `"~result"`. Use it as you want: in an event handler, as above, in an
effect, or inside `trackAsync` while the server renders. How it works:

- The Vite plugin compiles the call into a server function. Its body yields the
  dispatcher and dispatches the action by its tag, and it stays on the server;
  the browser gets a request in its place, so the dispatcher never reaches the
  browser.
- In the browser the call is Ripple's server-function request: a same-origin
  `POST` to `/_$_efkit_ui_$_/actions/<hash>`, tagged with the page the browser is
  on. It sends the action in its encoded form, a plain object, and the server
  function dispatches it in the environment of that page.
- The handler runs as an event of the module that lists the action, so that
  module's providers and the handler's own middleware apply. Every module that
  mounts UI has the dispatcher, so a component calls any listed action from
  whatever page it renders in, such as a layout's footer on every page. The
  action's Schema decodes the input before the handler runs, and an input it
  cannot decode fails.
- The answer is the value the handler returned. Ripple's transport carries
  values such as `Date` and `Map`, so the caller receives them as they are.
- A failed call rejects with the response's message. A `signal` aborts the request.
- While the server renders, the same function runs in process, in the page's
  environment, and no request is made.
- The route accepts same-origin requests only. This is not authentication or
  authorization: enforce your application's access policy before performing a
  mutation.

The example's counter shows the whole path: `Bump` takes `{ delta }` and declares
a number as its result, its handler changes a service of the counter module, and
the component keeps the answer in a tracked value.

<details>
<summary>Writing your own server function</summary>

A component may also keep a function of its own on the server:
`useServerAction(function* (…) { "use server"; … })` takes one function
expression, a generator or an async function, whose body starts with the
`"use server"` directive. It returns `(...args) => Promise<result>`; the Vite
plugin keeps the body on the server and gives the browser a request, and the body
cannot read the component's variables, so it takes them as arguments. A
generator reads the page's module services with `yield*`:

```ts
import { serviceKey } from "@efkit/core";
import { useServerAction } from "@efkit/ui-platform-ripple";
import { CounterService } from "../services/counter.service";

export function BumpTwice() @{
  const bump = useServerAction(function* (step) {
    "use server";
    const counter = yield* serviceKey(CounterService);
    return counter.bump(step);
  });
  <button onClick={async () => { await bump(2); }}>Bump</button>
}
```

</details>

<div data-llms-full-only>

### Live updates

An action handler, or a `"use server"` function, may return an Effect `Stream`,
such as `SubscriptionRef.changes` of a service's ref. Declare it as the action's
result, and the call resolves to an `AsyncIterable` of the elements:

```ts
import type { Stream } from "effect";
import { Schema } from "effect";

export class Visits extends Schema.TaggedClass<Visits>()("site.visits", {}) {
  declare readonly "~result": Stream.Stream<number>;
}

@Action(Visits)
export class VisitsAction {
  *handle(_context: ActionContext<typeof Visits>) {
    return (yield* serviceKey(VisitorsService)).visits;
  }
}
```

A component renders the count its handler loaded and follows the stream from an
effect, which runs in the browser only. The `AbortController` stops the stream when
the component unmounts:

```ts
import type { SlotProps } from "@efkit/ui-platform";
import { effect, track } from "ripple";
import { useDispatcher } from "@efkit/ui-platform-ripple";
import { Visits } from "../actions/visits.actions";

export function Visitors({ data }: SlotProps<number>) @{
  const visits = useDispatcher(Visits);
  const count = track(data);
  effect(() => {
    const abort = new AbortController();
    void (async () => {
      for await (const next of await visits(new Visits({}), { signal: abort.signal })) {
        count.value = next;
      }
    })().catch(() => {});
    return () => abort.abort();
  });
  <p>{`Visit #${count.value}, followed live`}</p>
}
```

The server renders the count in the page, and the browser then shows each next
element as the server produces it. The server answers the call as a stream that
runs with the services of the page the call came from; it ends when the component
unmounts, the browser stops reading or the request aborts. A component can also
pass the call to `trackAsync` inside `@try`, so that the server renders the first
element; the editor cannot map a file that contains `@try` (see
[getting started](/ui/getting-started/)).

</div>

### Showing the page again with the answer

After an action changed what the page shows, call `refresh()` from
`@efkit/ui-platform` inside the action. The browser then shows the page again
before the call settles, so the page and the value the caller receives agree, and
an optimistic value is not dropped in between:

```ts
import { refresh } from "@efkit/ui-platform";

@Action(AddItem)
export class AddItemAction {
  *handle({ payload }: ActionContext<typeof AddItem>) {
    // …change the cart…
    refresh();
  }
}
```

The page is fetched after the action answers, so this is one extra request that
the caller waits for, not a second call the author writes. `refresh()`
throws when it is not called while an action runs.

## Navigation

The browser follows links of your own origin without a page load. A click on
an `<a href>` asks the server for the page's payload alone and renders the page
itself; the server runs the `handle()` methods and does not render the page. The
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

A `handle()` can stop the render with `cancel()` from `@efkit/ui-platform`: a
document request is answered with `204`, and a navigation leaves the page and the
address as they are. Use it for a navigation that no longer matters or one that
opens a dialog instead:

```ts
import { cancel, Page, type PageEvent } from "@efkit/ui-platform";

@Page(Checkout, "/checkout")
export class CheckoutPage {
  *handle({ input }: PageEvent) {
    if (!signedIn(input.request)) {
      return cancel();
    }
    // …
  }
}
```

<div data-llms-full-only>

### What a navigation loads

A layout's `handle()` runs on every navigation. A page's `handle()` runs when the
page's route and query are not the ones the browser already holds data for. The
browser sends the pages it holds in an `x-efkit-have` header, and the server does
not load them again. So moving from `/users` to `/users/2` loads only
`/users/2`, and moving back loads nothing; `/users/2` to `/users/3` loads
`/users/3` alone. The list, its data and its state are not touched.

Data is held only for a page whose `handle()` did not read the request or the
handler's context (`input.request` or `input.event`): such a load can answer
differently to the next request, so it runs every time. The held data is what the
last navigation loaded. A navigation after a server action shows it as it was,
and `router.refresh()` loads every page again.

For what must run every time, the browser also sends a validator of what it
holds, and the server leaves out data that is the same: a layout's data, or the
data of a page whose `handle()` reads the request, is not sent again when it did not
change. The load still ran, so the data is as fresh as the request; only the bytes
are saved.

</div>

<div data-llms-full-only>

### What stays mounted

A component stays mounted while the route keeps its place: each layout, the page,
a slot page and the `@Slot` of a layout or page, so long as it is the same component
at that depth. A change to a
prop it reads, such as `params`, `data` or a layout's `data`, updates the part
of the component that reads it; its state stays. `/users/2` to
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
`vite` starts, and when a file changes, it reads the files `@UseUi(prefix, { routes })`
finds and the route of each `@Page` (a path, the `path` of its options, or the
`effect/ui` Route it names and imports), joins each path to its module's prefix
and writes `src/routes.gen.ts`:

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

A navigation runs each layout's `handle()` again, and the layout shows the new
data in place. `router.refresh()` does the same for the page the browser is on,
with no change of address: it loads every layout and page again, and each
component follows the new data in place. Use it after a server action changed
what a page or layout shows.

</div>

<div data-llms-full-only>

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

</div>
