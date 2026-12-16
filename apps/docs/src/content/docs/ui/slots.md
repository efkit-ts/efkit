---
title: Slots and detail views
description: Render one page inside another, or give a page or layout content of its own.
---

A slot is content a page or layout renders under a name. It is either a `@Slot`
module, which a host lists and always loads, or a page that fills a slot of the
page it sits under. Neither has a URL of its own except a slot page, which has
the URL of the page it is.

Use a `@Slot` when a part of a page needs its own data or services whenever the
host renders: a navigation menu, or a footer shared by pages. Use a slot page when
the content is a route of its own: a user detail beside a list.

## A list with a detail

The [UI example](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui)
declares `/users` as a page and `/users/:id` as a slot page of it:

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Page, type PageModule } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UsersList } from "./users-list.tsrx";
import { UsersModule } from "./users.module.js";
import { UsersService } from "./users.service.js";

@Page(UsersList, "/users")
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

@Page(UserDetail, { path: "/users/:id", slot: "details" })
@UseModule(UsersModule)
export class UserDetailPage implements PageModule<UserDto | undefined> {
  *load({ params }: PageInput) {
    const users = yield* serviceKey(UsersService);
    return users.find(params.id!);
  }
}
```

`slot: "details"` makes the page a slot page. The page is still an ordinary page:
it has a route, params, a `load()`, its own slots and its own services. Only
where it renders differs.

A URL matches one page. `/users` is `UsersPage` and `/users/2` is
`UserDetailPage`, the deeper and clearer match. Because `UserDetailPage` is a
slot page, the result is its **host** with it in the slot named `details`. The
host is the nearest page whose route is a prefix of the slot page's route, so the
slot page does not name it. The host's route cannot end in an optional parameter.

On `/users` only `UsersPage.load()` runs; `UserDetailPage.load()` runs only when
the URL is a user's.

## Render a slot page

The host reads the slot by its name, and it is `undefined` when the route has no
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

The detail can be styled as a modal. A complete modal also needs accessible
dialog behavior such as focus management and a way to close it. The example
uses a close link to `/users`; its page is not a complete modal component.

Moving between `/users`, `/users/2` and `/users/3` keeps `UsersList` mounted,
with its state, and loads only the slot page. The list's data is held by the
browser, so the server does not load it again; see
[Server and browser](/ui/server-and-browser/#what-a-navigation-loads). The slot
page follows its new params in place.

A slot page may be hosted by a layout when no page is a prefix of its route: the
layout reads the slot by its name, and its `children` is empty.

A startup error reports a slot page with no page or layout above it, one whose
nearest prefix page is itself a slot page, one whose host sits under different
layouts, and a name that its host already uses.

## A `@Slot` module

A `@Slot` is declared on its own and listed by its host. It has a component, an
optional `load()`, and its own module visibility:

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Slot, type SlotInput, type SlotModule } from "@efkit/ui-platform";
import { StatsModule } from "./stats.module.js";
import { StatsService } from "./stats.service.js";
import { Visitors } from "./visitors.tsrx";

@Slot(Visitors)
@UseModule(StatsModule)
export class VisitorsSlot implements SlotModule<number> {
  *load(_input: SlotInput) {
    const stats = yield* serviceKey(StatsService);
    return stats.visitors();
  }
}
```

The component receives `SlotProps<number>`, which contains `data` and `params`.
Its default name in the host is the class name, `VisitorsSlot`. Supply
`{ name: "visitors" }` as the second argument to `@Slot` to use `slots.visitors`
instead. Add it to the host's `slots` option:

```ts
@Page(Home, { path: "/", slots: [VisitorsSlot] })
```

Do not add the slot to `routes`: the host imports its declared slot. A `@Slot`
loads whenever its host renders, together with the host's own `load()`. For data
that is costly and needed only sometimes, read it in the component with a query
instead, so it runs when the component renders. Slot data is included in the
serialized page payload; do not return secrets.

## Slots on layouts

A layout can host slots the same way:

```ts
@Layout(AppShell, { path: "/", slots: [VisitorsSlot] })
class AppLayout {}
```

`AppShell` can render `slots.VisitorsSlot` in its footer. Every page wrapped
by the layout gets that slot. A layout can be exact if the slot and shell
belong only to one route. A slot of a layout is shared by every page under the
layout, so its `params` is empty; read the page with `useRouter()`.

The host chooses when to render a slot; the slot itself owns its data and the
services it reads. Import the service module on the slot if its `load()`
needs those providers.
