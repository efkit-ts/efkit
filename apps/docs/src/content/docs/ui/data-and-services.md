---
title: Data and services
description: Load server data, read module services, and type component props.
---

Pages, layouts, and slots can each define a `handle()` method. Efkit calls it
on the server before rendering and passes its result to that component as
`data`. A component's server data comes only from its handler's `handle()`;
to change something on the server from a component, call a
[server action](/ui/server-and-browser/#server-actions).

## Load a page

The UI example keeps users in an ordinary service. Its `UsersModule` provides
that service and mounts the page, so the page's `handle()` reads the service:

```ts
import { serviceKey } from "@efkit/core";
import { Page, type PageEvent, type PageHandler } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UsersList } from "./users-list.tsrx";
import { UsersService } from "./users.service.js";

@Page(UsersList, "/:id?")
class UsersPage implements PageHandler<readonly UserDto[]> {
  *handle({ input }: PageEvent) {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
```

The module mounts it with `@UseUi("/users", { routes: [UsersPage] })`, so the
route is `/users/:id?`. `input.params.id` is the matched route parameter.
`PageInput` also contains the declared route as `path`, the web `request`, the
HTTP handler's `event`, `search` for a page declared with a `Route`, and
`parents`: data from outer layouts.

`handle()` is optional. It can return a value, a Promise, or an Effect, or use
a generator as above. The generator form reads class services with
`yield* serviceKey(Token)` and Effect-key services with `yield* Service`. The
build's compiler wires the `serviceKey` calls; a unit test that runs a handler
without it needs Effect-key services.

## Services stay on the server

The module that owns the handlers provides their services, with `@UseLayer` on
the module, and `handle()` reads them. A service never reaches the browser:

- the browser build removes the `handle()` of every class marked `@Page`,
  `@Layout`, `@Slot` or `@Action`, and the imports only those bodies used, so a
  service a handler reads leaves the bundle with it. `@Action` comes from
  `@efkit/ui-platform`, which re-exports the dispatcher's decorator from
  `@efkit/events`; imported from `@efkit/events`, a server package whose
  decorators the browser build removes whole, it is stripped the same way;
- the browser build removes the `@UseLayer` of every module, with the imports only
  it used, so the providers a module lists are not in the bundle either;
- the dispatcher and event machinery are not in the browser bundle;
- the browser reaches the server only through `useDispatcher`, which the Vite plugin
  compiles into a request to a server function that manually dispatches one action
  (an action is an event; see
  [manual dispatch](/fundamentals/events/#manual-dispatch)), which the server
  validates and runs as an event of its module.

A component therefore shows what `handle()` returned and calls an action for
anything else. Code that only the browser runs is plain JavaScript that the
component imports. See [server and browser](/ui/server-and-browser/) for the call
and [what the browser receives](/ui/vite/#what-the-browser-receives) for the
build.

<div data-llms-full-only>

## Module visibility

A page, layout, or slot runs as an event of the module whose `@UseUi` mounts it.
Its `handle()` reads that module's providers, and the handler's own `@UseMiddleware` and other event
decorators apply. A handler does not gain the services of a module that mounts
a different layout or slot merely because they render together.

When multiple modules need a service, put it in an ordinary module and import
that module in each mounting module with `@UseModule`. A provider that is not
visible to the mounting module fails the request. The HTTP error pipeline
handles the failure; see [Modules and providers](/fundamentals/modules/) for
visibility.

</div>

## Layout data and parents

A layout can load data just like a page:

```ts
import { serviceKey } from "@efkit/core";
import { Layout, type LayoutHandler } from "@efkit/ui-platform";
import { UsersShell } from "./users-shell.tsrx";
import { UsersService } from "./users.service.js";

@Layout(UsersShell, "/")
class UsersLayout implements LayoutHandler<{ total: number }> {
  *handle() {
    const users = yield* serviceKey(UsersService);
    return { total: users.list().length };
  }
}
```

Mounted under `/users`, this layout wraps `/users`. For a request, Efkit loads the
outer layouts first, one after another, then the
page and the active slots of all the hosts together. A page receives the layout
results as `parents`, outermost first. A layout receives only its outer
layouts' results as `parents`. A layout without `handle()` contributes `undefined`
on the server.

A layout is shared by every page under its path, so its `handle()` takes a
`LayoutEvent` whose `input` is a `LayoutInput`: its own `path`, the `request`,
the `event` and `parents`, and no page's `params`. The layout component gets its
own `data`, `parents`, `children`, and `slots`. Read the page it is on with
`useRouter()`, which is reactive: a layout that kept its place across a
navigation sees the new page. Unlike `PageProps`, `LayoutProps` does not expose
`context`; use the layout's server-side `handle()` if it needs the request.

## Page, layout, and slot props

Use the public prop types to describe the data you expect:

| Type                                | Fields                                          |
| ----------------------------------- | ----------------------------------------------- |
| `PageProps<Data, Slots, Parents>`   | `data`, `params`, `parents`, `context`, `slots` |
| `LayoutProps<Data, Slots, Parents>` | `data`, `parents`, `children`, `slots`          |
| `SlotProps<Data>`                   | `data`, `params`                                |

`Slots` is a union of slot **names**, and `Parents` is a readonly tuple of
layout data, outermost first. For example, if the only layout around a page
loads `{ total: number }` and the page declares the slot `details`:

```ts
import type { PageProps } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";

export type UsersProps = PageProps<readonly UserDto[], "details", readonly [{ total: number }]>;
```

In Ripple, a component can use that type on its props:

```ts
import type { UsersProps } from "./users-props.js";

export function UsersList({ data, slots }: UsersProps) @{
  <>
    <p>{`${data.length} users`}</p>
    @if (slots.details) {
      <div>{slots.details}</div>
    }
  </>
}
```

The type describes the shape you declare; the proof does not generate
route-specific parameter types. Slot values are renderer values. The
`params` type is a string record, so check an optional parameter before
using it.

<div data-llms-full-only>

## URL and query context

`PageProps.context` contains:

- `url`: the request's absolute URL.
- `query`: a record of query-string names and values. For repeated names, the
  last value wins.

For `/dashboard?range=week`, a page can read `context.query.range`. The
[example dashboard](https://github.com/efkit-ts/efkit/blob/main/examples/example-ui/src/modules/dashboard/components/dashboard.tsrx)
renders that value.

This context is a small, serializable view for the component. The web
`request` and Efkit HTTP `event` belong to `handle()` on the server; they are
not fields on `PageProps.context`. A slot's `handle()` receives a `SlotEvent`
whose `input` is a `SlotInput`, containing `params`, `request`, and `event`.

</div>

## Serialization and safety

The document includes a JSON payload containing the route, parameters,
page and layout data, context, and slot data. Anyone receiving the HTML can
read it, including data for a slot the host chose not to display. Never put
secrets in a return value or URL query string.

Use values that can be represented in JSON. For example, circular objects
and `BigInt` cannot be serialized by `JSON.stringify`. JSON also turns an
`undefined` array element into `null`, so a layout without `handle()` appears
as `null` in the browser payload's `parents` array.
