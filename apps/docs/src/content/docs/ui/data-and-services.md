---
title: Data and services
description: Load server data, read module services, and type component props.
---

Pages, layouts, and slots can each define a `load()` method. Efkit calls it
on the server before rendering and passes its result to that component as
`data`.

## Load a page

The UI example keeps users in an ordinary service. Its `UsersModule`
registers that service; the page imports the module and reads the service:

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Page, type PageInput, type PageModule } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UsersList } from "./users-list.tsrx";
import { UsersModule } from "./users.module.js";
import { UsersService } from "./users.service.js";

@Page(UsersList, "/users/:id?")
@UseModule(UsersModule)
class UsersPage implements PageModule<readonly UserDto[]> {
  *load(input: PageInput) {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
```

`input.params.id` is the matched route parameter. `PageInput` also contains
the declared route as `path`, the web `request`, the HTTP handler's `event`,
and `parents`: data from outer layouts.

`load()` is optional. It can return a value, a Promise, or an Effect, or use
a generator as above. The generator form can read visible class services with
`yield* serviceKey(...)`. Perform the class-service read in the outer
generator of `load()`: a nested generator does not receive that module view.

## Module visibility

Each page, layout, and slot loads through its **own** module. A page does
not gain a sibling layout's or slot's services merely because they render
together.

When multiple parts need a service, put it in an ordinary module and import
that module in each part with `@UseModule`. A provider that is not visible
to the loading module fails the request. The HTTP error pipeline handles the
failure; see [Modules and providers](/fundamentals/modules/) for visibility.

## Layout data and parents

A layout can load data just like a page:

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Layout, type LayoutModule } from "@efkit/ui-platform";
import { UsersShell } from "./users-shell.tsrx";
import { UsersModule } from "./users.module.js";
import { UsersService } from "./users.service.js";

@Layout(UsersShell, "/users")
@UseModule(UsersModule)
class UsersLayout implements LayoutModule<{ total: number }> {
  *load() {
    const users = yield* serviceKey(UsersService);
    return { total: users.list().length };
  }
}
```

For a request, Efkit loads the outer layouts first, one after another, then the
page and the active slots of all the hosts together. A page receives the layout
results as `parents`, outermost first. A layout receives only its outer
layouts' results as `parents`. A layout without `load()` contributes `undefined`
on the server.

A layout is shared by every page under its path, so its `load()` takes a
`LayoutInput`: its own `path`, the `request`, the `event` and `parents`, and no
page's `params`. The layout component gets its own `data`, `parents`,
`children`, and `slots`. Read the page it is on with `useRouter()`, which is
reactive: a layout that kept its place across a navigation sees the new page.
Unlike `PageProps`, `LayoutProps` does not expose `context`; use the layout's
server-side `load()` if it needs the request.

## Page, layout, and slot props

Use the public prop types to describe the data you expect:

| Type                                | Fields                                          |
| ----------------------------------- | ----------------------------------------------- |
| `PageProps<Data, Slots, Parents>`   | `data`, `params`, `parents`, `context`, `slots` |
| `LayoutProps<Data, Slots, Parents>` | `data`, `parents`, `children`, `slots`          |
| `SlotProps<Data>`                   | `data`, `params`                                |

`Slots` is a union of slot **names**, and `Parents` is a readonly tuple of
layout data, outermost first. For example, if the only layout around a page
loads `{ total: number }` and the page hosts `UserDetailSlot`:

```ts
import type { PageProps } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";

export type UsersProps = PageProps<
  readonly UserDto[],
  "UserDetailSlot",
  readonly [{ total: number }]
>;
```

In Ripple, a component can use that type on its props:

```ts
import type { UsersProps } from "./users-props.js";

export function UsersList({ data, params, slots }: UsersProps) @{
  <>
    <p>{`${data.length} users`}</p>
    @if (params.id) {
      <div>{slots.UserDetailSlot}</div>
    }
  </>
}
```

The type describes the shape you declare; the proof does not generate
route-specific parameter types. Slot values are renderer values. The
`params` type is a string record, so check an optional parameter before
using it.

## URL and query context

`PageProps.context` contains:

- `url`: the request's absolute URL.
- `query`: a record of query-string names and values. For repeated names, the
  last value wins.

For `/dashboard?range=week`, a page can read `context.query.range`. The
[example dashboard](https://github.com/efkit-ts/efkit/blob/main/examples/example-ui/src/modules/dashboard/components/dashboard.tsrx)
renders that value.

This context is a small, serializable view for the component. The web
`request` and Efkit HTTP `event` belong to `load()` on the server; they are
not fields on `PageProps.context`. A slot's `load()` receives
`SlotInput`, containing `params`, `request`, and `event`.

## Serialization and safety

The document includes a JSON payload containing the route, parameters,
page and layout data, context, and slot data. Anyone receiving the HTML can
read it, including data for a slot the host chose not to display. Never put
secrets in a return value or URL query string.

Use values that can be represented in JSON. For example, circular objects
and `BigInt` cannot be serialized by `JSON.stringify`. JSON also turns an
`undefined` array element into `null`, so a layout without `load()` appears
as `null` in the browser payload's `parents` array.

The current proof does not project Effect service keys registered by module
hooks into `load()`. Class services registered through module providers are
the demonstrated path.
