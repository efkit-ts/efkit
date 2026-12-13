---
title: Change tracker
description: Track changes to application objects and notify the handlers that wait for them.
---

`@efkit/change-tracker` watches a working copy of an object, computes the
change between the original and the copy, and runs the handlers whose events
matched. It never saves anything: the application decides when to persist and
when to notify.

## Track and notify

Resolve `ChangeTrackerService` in a module that declares `UseChangeTracker`.

```ts
import { ChangeTrackerService } from "@efkit/change-tracker";
import { Module, serviceKey } from "@efkit/core";

class UpdateUser {
  *execute(original: User, email: string, actor: string) {
    const tracker = yield* serviceKey(ChangeTrackerService);
    const user = tracker.track(original, { ignore: ["/updatedAt"] });
    user.email = email;
    user.profile.city = "Tokyo";
    yield* tracker.notifyEffect([user], { actor });
    return user.$snapshot();
  }
}
```

`track()` returns a working copy: writes touch the copy, never the original.
`notifyEffect` takes an array of copies and the context every handler receives.
`notify` is the same call for code that cannot run an Effect.

A copy holds JSON values and `Date`s and keeps the class of its entity, so its
methods read and write the copy. Besides plain writes, `$merge`, `$replace`,
`$add` and `$remove` take typed JSON Pointers, `$create` supplies the entity of
a creation, `$delete` marks a deletion, and `$snapshot` and `$serialize` return
copies.

## Read a change

Each handler receives a `ChangeSet`:

| Member                       | Result                                            |
| ---------------------------- | ------------------------------------------------- |
| `op`                         | `create`, `update` or `delete`.                   |
| `before`, `after`            | The snapshots around the change.                  |
| `patches`                    | The JSON Patch from `before` to `after`.          |
| `has(path)`                  | Whether the change touches a path.                |
| `changedTo`, `changedFrom`   | Whether a path changed to or from a value.        |
| `transition(path, from, to)` | Whether a path changed from one value to another. |
| `toJson()`                   | The changed fields, for a partial update.         |

```ts
change.transition("/status", "pending", "cancelled"); // true
change.toJson(); // { status: "cancelled" }
```

## Declare events and handlers

`createChangeEvent` ties a predicate to an entity class. A handler subscribes
with `OnChange`, or with `OnAllOf` to run once when several events matched in
the same notification.

```ts
import type { ChangeHandler, ChangeContext } from "@efkit/change-tracker";
import { createChangeEvent, OnChange, UseChangeTracker } from "@efkit/change-tracker";

const UserEmailChanged = createChangeEvent(User, (change) => change.has("/email"));

@OnChange(UserEmailChanged)
class AuditEmail implements ChangeHandler<User, { actor: string }> {
  handle(context: ChangeContext<User, { actor: string }>) {
    // `audit` is an application service.
    return audit.log(
      context.context.actor,
      context.change.before?.email,
      context.change.after?.email,
    );
  }
}

@Module()
@UseChangeTracker({ handlers: [AuditEmail] })
class UsersModule {}
```

Each event matches at most once per notification. Handlers run one at a time,
in the order they were registered, and the first failure ends the batch: the
module's error handlers see it, then the caller. A handler can also be a
Promise, a generator or an Effect.

Every registration joins the application's tracker. To notify one
registration's handlers only, give it its own token:

```ts
import { createToken } from "@efkit/core";

const ordersTracker = createToken<ChangeTrackerService>("orders/tracker");

@UseChangeTracker({ handlers: [OrdersHandler], tracker: ordersTracker })
```

## React around a handler

Each handler is an event under `ChangeLifecycle`: `match` runs once the change
matched an event, `notified` after the handler returned. Pass the middleware in
`middleware`.

```ts
@Middleware()
class AuditTrail {
  @OnStage(ChangeLifecycle, "match")
  match(context: ChangeContext) {
    // Runs before the handler.
  }

  @OnStage(ChangeLifecycle, "notified")
  notified(context: ChangeContext) {
    // Runs after the handler returned.
  }
}
```

See the [`@efkit/change-tracker` reference](/api/change-tracker/).
