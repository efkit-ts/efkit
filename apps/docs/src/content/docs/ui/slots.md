---
title: Slots and detail views
description: Render one page inside another, or give a page or layout content of its own.
---

A slot is content a page or layout renders under a name. Two things can be a
slot: a `@Slot` module, and a page declared `asSlot`. A page or layout lists the
names it renders in `slots`, and reads each under `props.slots`. A name is a
plain string, so a host never imports what fills it.

Use a `@Slot` when a part of a page needs its own data or services whenever the
host renders: a navigation menu, or a footer shared by pages. Use a slot page when
the content is a route of its own: a user detail beside a list.

## A list with a detail

The [UI example](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui)
declares `/users` as a page that renders a slot named `details`, and `/users/:id`
as the page that fills it:

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Page, type PageModule } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UsersList } from "./users-list.tsrx";
import { UsersModule } from "./users.module.js";
import { UsersService } from "./users.service.js";

@Page(UsersList, { path: "/users", slots: ["details"] })
@UseModule(UsersModule)
export class UsersPage implements PageModule<readonly UserDto[]> {
  *load() {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
```

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Page, type PageInput, type PageModule } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UserDetail } from "./user-detail.tsrx";
import { UsersModule } from "./users.module.js";
import { UsersService } from "./users.service.js";

@Page(UserDetail, { path: "/users/:id", asSlot: "details" })
@UseModule(UsersModule)
export class UserDetailPage implements PageModule<UserDto | undefined> {
  *load({ params }: PageInput) {
    const users = yield* serviceKey(UsersService);
    return users.find(params.id!);
  }
}
```

`asSlot: "details"` makes the page a slot page. The page is still an ordinary
page: it has a route, params, a `load()`, its own slots and its own services.
Only where it renders differs.

A URL matches one page. `/users` is `UsersPage` and `/users/2` is
`UserDetailPage`, the deeper and clearer match. Because `UserDetailPage` is a
slot page, it renders in the slot named `details` of the first page or layout
that lists the name, looking from the nearest page whose route is a prefix of its
own, then outward through the layouts above it. When several list the name, the
nearest renders the slot page and the others get nothing for that URL. That page,
when there is one, stays on screen behind it. The slot page does not name its
owner; the owner names the slot.

On `/users` only `UsersPage.load()` runs; `UserDetailPage.load()` runs only when
the URL is a user's.

## Render a slot page

The owner reads the slot by its name, and it is `undefined` when the route has no
slot page. This Ripple component renders it conditionally:

```ts
export function UsersList({ data, slots }) @{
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

Moving between `/users`, `/users/2` and `/users/3` keeps `UsersList` mounted,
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

## A `@Slot` module

A `@Slot` is declared on its own, with its name. It has a component, an optional
`load()`, and its own module visibility:

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Slot, type SlotInput, type SlotModule } from "@efkit/ui-platform";
import { StatsModule } from "./stats.module.js";
import { StatsService } from "./stats.service.js";
import { Visitors } from "./visitors.tsrx";

@Slot(Visitors, "visitors")
@UseModule(StatsModule)
export class VisitorsSlot implements SlotModule<number> {
  *load(_input: SlotInput) {
    const stats = yield* serviceKey(StatsService);
    return stats.visitors();
  }
}
```

The component receives `SlotProps<number>`, which contains `data` and `params`.
A slot's name is unique in the application. Mount the module with the
application's `routes`, which find it by its folder (`slots/`) or list it. A page
or layout then lists the name:

```ts
@Page(Home, { path: "/", slots: ["visitors"] })
```

and reads `slots.visitors`. A `@Slot` loads whenever a host that lists it renders,
together with the host's own `load()`. For data that is costly and needed only
sometimes, read it in the component with a query instead, so it runs when the
component renders. Slot data is included in the serialized page payload; do not
return secrets.

## Slots on layouts

A layout can host slots the same way:

```ts
@Layout(AppShell, { path: "/", slots: ["visitors"] })
class AppLayout {}
```

`AppShell` can render `slots.visitors` in its footer. Every page wrapped
by the layout gets that slot. A layout can be exact if the slot and shell
belong only to one route. A slot of a layout is shared by every page under the
layout, so its `params` is empty; read the page with `useRouter()`.

The host chooses when to render a slot; the slot itself owns its data and the
services it reads. Import the service module on the slot if its `load()`
needs those providers.
