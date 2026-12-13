# @efkit/change-tracker

[![npm](https://img.shields.io/npm/v/@efkit/change-tracker/alpha)](https://www.npmjs.com/package/@efkit/change-tracker)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/change-tracker)

`ChangeTrackerService` tracks changes to application objects and notifies the
handlers that wait for them. Tracking never saves anything: the caller owns
persistence and chooses when to notify.

```ts
import type { ChangeHandler, ChangeContext } from "@efkit/change-tracker";
import {
  ChangeTrackerService,
  createChangeEvent,
  OnChange,
  UseChangeTracker,
} from "@efkit/change-tracker";
import { Module, serviceKey, UseLayer } from "@efkit/core";

class User {
  constructor(
    public id: string,
    public email: string,
    public isActive = false,
  ) {}
}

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

class UpdateUser {
  *execute(original: User, email: string, actor: string) {
    const tracker = yield* serviceKey(ChangeTrackerService);
    const user = tracker.track(original, { ignore: ["/isActive"] });
    user.email = email;
    yield* tracker.notifyEffect([user], { actor });
    return user.$snapshot();
  }
}

@Module()
@UseLayer(UpdateUser)
@UseChangeTracker({ handlers: [AuditEmail] })
class UsersModule {}
```

`track(entity, options?)` returns a working copy. Writes touch the copy and
never the original, and `notifyEffect` hands each change to the handlers whose
events matched. `notify` is the same call for code that cannot run an Effect.

A notification takes tracked copies, or change sets given as they are:

```ts
yield * tracker.notifyEffect([user, order], { actor });
yield * tracker.notifyEffect([new ChangeSet(serialized)], { actor });
```

A copy contributes its change only when it has anything to notify: an
unchanged update, a creation without `$create`, or a change inside ignored
paths is skipped.

An event matches a change by the class of its entity. The snapshots of a
change set keep the class of the entity they were taken from, so a set built
from `$serialize()` raises its events; one rebuilt from JSON holds plain
objects and raises none.

## The tracked copy

```ts
const user = tracker.track(original, { ignore: ["/updatedAt"] });
user.email = "new@example.com";
user.profile.city = "Tokyo";
user.tags.push("admin");
user.$merge({ profile: { city: "Osaka" } });
user.$replace("/isActive", true);
user.$add("/tags/-", "staff");
user.$remove("/profile/nickname");
```

| Member                  | Effect                                                             |
| ----------------------- | ------------------------------------------------------------------ |
| `$change`               | The change below the copy: `state`, `op`, `original`, `current`.   |
| `$merge(partial)`       | Deep-merges records; an array, a `Date` or another value replaces. |
| `$replace(path, value)` | Replaces the value at an existing path.                            |
| `$add(path, value)`     | Adds a property or an array element; `/tags/-` appends.            |
| `$remove(path)`         | Removes the property or array element at a path.                   |
| `$create(entity)`       | Gives a change that started with `track<T>(null)` its entity.      |
| `$delete()`             | Marks the entity deleted; later writes fail.                       |
| `$isDirty`              | Whether there is anything to notify.                               |
| `$snapshot()`           | A copy of the working value, or `null` once deleted.               |
| `$serialize()`          | `{ op, before, after, patches }`, each a copy, to store or send.   |

Paths are typed JSON Pointers: `$replace("/emial", …)` does not compile, and a
value must fit the path. `valueAt(entity, path)` reads one. `$serialize()` does
not reset the baseline, so notifying the same copy twice fires its events
again. `new ChangeSet(serialized)` rebuilds a change set from what
`$serialize()` returned.

A tracked entity holds JSON values and `Date`s: records, arrays, strings,
numbers, booleans and `null`. An instance keeps its prototype, so its methods
read and write the copy. `track()` rejects anything else: a `Map`, a `Set`, a
function, a `bigint` or a reference back to an ancestor. A property whose value
is `undefined` is absent, as it is in JSON.

## Change sets

A `ChangeSet<T>` is what a handler and an event's predicate read.

| Member                       | Result                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| `op`                         | `create`, `update` or `delete`.                                                       |
| `before`, `after`            | The snapshots; `null` before a creation and after a deletion.                         |
| `patches`                    | The JSON Patch from `before` to `after`.                                              |
| `has(path)`                  | Whether the change touches the path, a path below it or a container above it.         |
| `changedTo(path, value)`     | Whether the path changed and holds `value` after the change.                          |
| `changedFrom(path, value)`   | Whether the path changed and held `value` before the change.                          |
| `transition(path, from, to)` | `changedFrom(path, from) && changedTo(path, to)`.                                     |
| `toJson({ removedAs })`      | The changed fields; removed ones are `null`, `undefined` (`keep`) or absent (`omit`). |

Dates compare by time. A field the change added matches `null` in
`changedFrom`; one it removed matches `null` in `changedTo`.

## Events and handlers

`createChangeEvent(Entity, predicate)` defines an event of an entity class. An
event matches a change when the entity is an instance of its class and the
predicate accepts the change set.

```ts
const OrderCancelled = createChangeEvent(Order, (change) =>
  change.transition("/status", "pending", "cancelled"),
);

@OnChange(OrderCancelled)
class Refund implements ChangeHandler<Order> {
  handle(context: ChangeContext<Order>) {
    // context.change is the matched change set; context.matched is OrderCancelled.
  }
}

@OnAllOf(UserEmailChanged, OrderCancelled)
class Review implements CompositeChangeHandler {
  handle(context: CompositeChangeContext) {
    const order = context.changes.get(OrderCancelled); // ChangeSet<Order>
  }
}
```

- `@OnChange(event)` subscribes a `ChangeHandler`. Stack it to subscribe to
  several: `handle` runs once for each event that matched.
- `@OnAllOf(a, b, …)` subscribes a `CompositeChangeHandler`. `handle` runs once
  per notification in which every event matched.
- A handler returns nothing, or a Promise, a generator or an Effect that
  completes: the invocation contract of every Efkit handler.

One notification is one batch. Each event matches at most once: the first
change its predicate accepts supplies its change set, and two notifications
never combine their matches. Handlers run one at a time, in the order they were
registered, and each gets its own event, scope and store. The batch is taken
when the Effect runs, so a later write to the copy is not seen.

## Registration

`@UseChangeTracker({ handlers, middleware?, errorHandlers? })` registers the
handlers through `EventModule` and binds the tracker. Every registration
without a `tracker` joins the application's `ChangeTrackerService`; name a
token to get a tracker that notifies only that registration's handlers.

| Option          | Effect                                                       |
| --------------- | ------------------------------------------------------------ |
| `handlers`      | Handler classes; each declares `OnChange` or `OnAllOf`.      |
| `middleware`    | Middleware for `ChangeLifecycle`, as `EventModule` takes it. |
| `errorHandlers` | Handlers for a failure of one of these handlers.             |
| `tracker`       | A token that binds a tracker to these handlers only.         |

A failing handler ends the batch: its module's error handlers see the failure
with `source` `change` and `step` `change.handle`, and the caller receives the
same error. Later handlers do not run.

## Middleware

Each handler runs as an event under `ChangeLifecycle`. Pass middleware in the
registration's `middleware`, or declare it on the module's class with
`@UseChangeMiddleware(...)`; it then applies to the handlers that module
registers on the application's tracker, after the registration's entries:

```ts
@Middleware()
class AuditTrail {
  @OnStage(ChangeLifecycle, "match")
  match(context: ChangeContext) {
    // Runs once the change matched an event and before the handler.
  }

  @OnStage(ChangeLifecycle, "notified")
  notified(context: ChangeContext) {
    // Runs after the handler returned.
  }
}
```

See the [`@efkit/change-tracker` reference](/api/change-tracker/).
