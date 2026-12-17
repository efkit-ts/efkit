---
title: Slots and detail views
description: Render one page inside another, or give a page or layout content of its own.
---

A slot is content a page or layout renders under a name. Two things can be a
slot: a `@Slot` handler, and a page declared `asSlot`. A page or layout lists the
names it renders in `slots`, and reads each under `props.slots`. A name is a
string; the class that provides it returns it from [`slot()`](#name-a-slot-with-its-class).

Use a `@Slot` when a part of a page needs its own data or services whenever the
host renders: a navigation menu, or a footer shared by pages. Use a slot page when
the content is a route of its own: a user detail beside a list.

## A list with a detail

The [UI example](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui)
declares `/users` as a page that renders a slot named `details`, and `/users/:id`
as the page that fills it. The module mounts them under the prefix `/users`, so
their paths are `/` and `/:id`:

```ts
import { serviceKey } from "@efkit/core";
import { Page, type PageHandler } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UserDetailPage } from "./user-detail.pages.js";
import { UsersList } from "./users-list.tsrx";
import { UsersService } from "./users.service.js";

@Page(UsersList, { path: "/", slots: [UserDetailPage.slot()] })
export class UsersPage implements PageHandler<readonly UserDto[]> {
  *handle() {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
```

```ts
import { serviceKey } from "@efkit/core";
import { Page, type PageEvent, type PageHandler } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UserDetail } from "./user-detail.tsrx";
import { UsersService } from "./users.service.js";

@Page(UserDetail, { path: "/:id", asSlot: "details" })
export class UserDetailPage implements PageHandler<UserDto | undefined> {
  declare static slot: () => string;

  *handle({ input }: PageEvent) {
    const users = yield* serviceKey(UsersService);
    return users.find(input.params.id!);
  }
}
```

```ts
@Module()
@UseLayer(UsersService)
@UseUi("/users", { routes: [UsersPage, UserDetailPage] })
export class UsersModule {}
```

`asSlot: "details"` makes the page a slot page. The page is still an ordinary
page: it has a route, params, a `handle()`, its own slots and the services of its
module. Only where it renders differs.

## Name a slot with its class

A class that provides a slot, a `@Slot` or a page declared `asSlot`, has a static
`slot()` that returns its name. List `Provider.slot()` in `slots` instead of the
name, so a typo is a compile error rather than a name nobody provides. TypeScript
cannot see what a decorator adds to a class, so the class declares it once; the
line emits nothing at runtime:

```ts
declare static slot: () => string;
```

A bare string stays accepted in `slots`. A class that already has its own static
`slot` cannot provide a slot.

A URL matches one page. `/users` is `UsersPage` and `/users/2` is
`UserDetailPage`, the deeper and clearer match. Because `UserDetailPage` is a
slot page, it renders in the slot named `details` of the first page or layout
that lists the name, looking from the nearest page whose route is a prefix of its
own, then outward through the layouts above it. When several list the name, the
nearest renders the slot page and the others get nothing for that URL. That page,
when there is one, stays on screen behind it. The slot page does not name its
owner; the owner names the slot.

On `/users` only `UsersPage.handle()` runs; `UserDetailPage.handle()` runs only when
the URL is a user's.

## Render a slot page

The owner reads the slot by its name, and it is `undefined` when the route has no
slot page. This Ripple component renders it conditionally:

```ts
import type { PageProps } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";

export function UsersList({ data, slots }: PageProps<readonly UserDto[], "details">) @{
  <>
    <ul>
      @for (const user of data; key user.id) {
        <li><a href={`/users/${user.id}`}>{user.name}</a></li>
      }
    </ul>
    @if (slots.details) {
      <div class="detail">{slots.details}</div>
    }
  </>
}
```

A layout can own the slot instead, to render it over any page below it. A layout
that lists `"modal"` renders `slots.modal` beside its `children`; the page behind
the slot page stays in `children`, and `children` is empty when no page is behind
it.

The detail can be styled as a modal. A complete modal also needs accessible
dialog behavior such as focus management and a way to close it. The example
uses a close link to `/users`; its page is not a complete modal component.

Closing the slot page, from `/users/2` back to `/users`, shows the page behind it
from what the browser holds, with no request, as long as that page's `handle()`
did not read the request. Moving between `/users`, `/users/2` and `/users/3` keeps `UsersList` mounted,
with its state, and loads only the slot page. The list's data is held by the
browser, so the server does not load it again; see
[Server and browser](/ui/server-and-browser/#what-a-navigation-loads). The slot
page follows its new params in place.

Startup reports these mistakes:

- a name listed that nothing provides;
- a slot page that no page or layout above it lists;
- a slot page whose nearest prefix page is itself a slot page, whose behind page
  ends in an optional parameter, or whose behind page sits under different
  layouts;
- a slot page whose name is also a `@Slot`, and two `@Slot`s with one name;
- two components that render together listing the same `@Slot`, whose data
  travels under its name.

## A `@Slot` handler

A `@Slot` is declared on its own, with its name. It has a component and an
optional `handle()`, and it reads the services of the module that mounts it:

```ts
import { serviceKey } from "@efkit/core";
import { Slot, type SlotHandler } from "@efkit/ui-platform";
import { StatsService } from "./stats.service.js";
import { Visitors } from "./visitors.tsrx";

@Slot(Visitors, "visitors")
export class VisitorsSlot implements SlotHandler<number> {
  declare static slot: () => string;

  *handle() {
    const stats = yield* serviceKey(StatsService);
    return stats.visitors();
  }
}
```

The component receives `SlotProps<number>`, which contains `data` and `params`.
A slot's name is unique in the application. Mount the handler with its module's
`@UseUi` `routes`, which find it by its folder (`slots/`) or list it; it is not
served as a route. A page or layout then lists the name:

```ts
@Page(Home, { path: "/", slots: [VisitorsSlot.slot()] })
```

and reads `slots.visitors`. A `@Slot` loads whenever a host that lists it renders,
together with the host's own `handle()`. For data that is costly and needed only
sometimes, have the component call a [server action](/ui/server-and-browser/#server-actions)
instead, so it runs when it is needed. Slot data is included in the serialized page payload; do not
return secrets.

## Slots on layouts

A layout can host slots the same way:

```ts
@Layout(AppShell, { path: "/", slots: [VisitorsSlot.slot()] })
class AppLayout {}
```

`AppShell` can render `slots.visitors` in its footer. Every page wrapped
by the layout gets that slot. A layout can be exact if the slot and shell
belong only to one route. A slot of a layout is shared by every page under the
layout, so its `params` is empty; read the page with `useRouter()`.

The host chooses when to render a slot; the slot itself owns its data. Its
`handle()` runs in the module that mounts the slot, so it reads that module's
services: provide them in that module.
