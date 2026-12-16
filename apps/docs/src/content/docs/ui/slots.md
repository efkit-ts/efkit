---
title: Slots and detail views
description: Give a page or layout independently loaded content.
---

A slot is content owned by a page or layout. It has a component, an optional
`load()`, and its own module visibility. It does not have a URL of its own.

Use a slot when a part of a page needs its own data or services: a user
detail beside a list, a navigation menu, or a footer shared by pages. The
host decides where—and whether—to render it.

## A list with a path-based detail

The [UI example](https://github.com/efkit-ts/efkit/tree/main/examples/example-ui)
uses one `UsersPage` for `/users` and `/users/:id`. Its `UserDetailSlot`
reads the `id` parameter and looks up the user.

The shared service is registered in `UsersModule`. Both the page and the
slot import that module:

```ts
import { Module, UseLayer } from "@efkit/core";
import { UsersService } from "./users.service.js";

@Module()
@UseLayer(UsersService)
export class UsersModule {}
```

Declare the slot:

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Slot, type SlotInput, type SlotModule } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UserDetail } from "./user-detail.tsrx";
import { UsersModule } from "./users.module.js";
import { UsersService } from "./users.service.js";

@Slot(UserDetail, { when: ({ params }) => params.id !== undefined })
@UseModule(UsersModule)
export class UserDetailSlot implements SlotModule<UserDto | undefined> {
  *load({ params }: SlotInput) {
    const users = yield* serviceKey(UsersService);
    return users.find(params.id!);
  }
}
```

The component receives `SlotProps<UserDto | undefined>`, which contains
`data` and `params`. Its default name in the host is the class name,
`UserDetailSlot`. Supply `{ name: "detail" }` as the second argument to
`@Slot` to use `slots.detail` instead.

Declare the page and list the slot in its options:

```ts
import { serviceKey, UseModule } from "@efkit/core";
import { Page, type PageModule } from "@efkit/ui-platform";
import type { UserDto } from "./user.dto.js";
import { UserDetailSlot } from "./user-detail-slot.js";
import { UsersList } from "./users-list.tsrx";
import { UsersModule } from "./users.module.js";
import { UsersService } from "./users.service.js";

@Page(UsersList, { path: "/users/:id?", slots: [UserDetailSlot] })
@UseModule(UsersModule)
export class UsersPage implements PageModule<readonly UserDto[]> {
  *load() {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
```

Add `UsersPage` to `@UseUi({ routes: [...] })`. Do not add the slot to
`routes`: the page imports its declared slot.

## Render the slot

On `/users`, show the list. On `/users/2`, keep the list and render the
detail. This Ripple component renders the slot conditionally:

```ts
export function UsersList({ data, params, slots }) @{
  <>
    <ul>
      @for (const user of data; key user.id) {
        <li><a href={`/users/${user.id}`}>{user.name}</a></li>
      }
    </ul>
    @if (params.id) {
      <div class="detail">{slots.UserDetailSlot}</div>
    }
  </>
}
```

The detail can be styled as a modal. A complete modal also needs accessible
dialog behavior such as focus management and a way to close it. The example
uses a close link to `/users`; its slot is not a complete modal component.

A slot is active unless its `when` says otherwise. `when` takes the same
`SlotInput` as `load()` and decides before anything runs: an inactive slot is
not loaded, `slots.UserDetailSlot` is `undefined` for its host, and the browser
does not make it. A host that merely hides a slot in its own component cannot
spare the load, because the server does not see that, so gate such a slot with
`when`. The page's `load()` and the loads of its active slots run together.
Slot data is included in the serialized page payload; do not return secrets.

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
