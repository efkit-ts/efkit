# @efkit/state-machine

[![npm](https://img.shields.io/npm/v/@efkit/state-machine/alpha)](https://www.npmjs.com/package/@efkit/state-machine)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/state-machine)

`defineStateMachine(Entity, field, commands)` turns a plain table of
transitions into a machine. A command runs a guard, writes the state field of
a tracked copy and notifies the handlers of that one transition, through the
[change tracker](https://github.com/efkit-ts/efkit/blob/next/packages/extensions/change-tracker/README.md).

```ts
import type { ChangeHandler, ChangeContext } from "@efkit/change-tracker";
import { ChangeTrackerService, OnChange } from "@efkit/change-tracker";
import { Module, serviceKey } from "@efkit/core";
import { defineStateMachine, UseStateMachine } from "@efkit/state-machine";

class Order {
  constructor(
    public id: string,
    public status = "draft",
    public reserved = 0,
    public shipped = false,
  ) {}
}

const orderFlow = defineStateMachine(Order, "/status", {
  submit: { from: "draft", to: "pending" },
  pay: {
    from: "pending",
    to: "paid",
    guard: (order, input: { amount: number }) => order.reserved >= input.amount,
  },
  cancel: { from: ["pending", "paid"], to: "cancelled", guard: (order) => !order.shipped },
});

@OnChange(orderFlow.pay)
class ChargePayments implements ChangeHandler<Order, { amount: number }> {
  handle(context: ChangeContext<Order, { amount: number }>) {
    return payments.charge(context.change.after.id, context.context.amount);
  }
}

class PayOrder {
  *execute(order: Order, amount: number) {
    const tracker = yield* serviceKey(ChangeTrackerService);
    const flow = yield* serviceKey(orderFlow);
    const copy = tracker.track(order);
    yield* flow.transition("pay", copy, { amount });
    return copy.$snapshot();
  }
}

@Module()
@UseLayer(PayOrder)
@UseStateMachine(orderFlow, { handlers: [ChargePayments] })
class OrdersModule {}
```

`defineStateMachine` returns the token to resolve the machine with,
`serviceKey(orderFlow)`, and carries the event of each command,
`orderFlow.pay`, for handlers to subscribe to. `transition(command, copy,
input?)` is typed from the table: an unknown command, a state the field cannot
hold or a missing input does not compile.

## A command

| Property | Effect                                                          |
| -------- | --------------------------------------------------------------- |
| `from`   | The state, or states, the command leaves.                       |
| `to`     | The state the command writes.                                   |
| `guard`  | A pure `(entity, input) => boolean` that runs before the write. |

A guard compares any field of the entity with the command's input. It gets a
copy of the entity, so it cannot write the tracked one, and it must return
synchronously: anything that needs a service or an Effect belongs in a handler.

A dispatch runs four steps. It checks the copy's state against `from` and runs
the guard, writes `to` through the copy, and notifies the registration's
handlers of that transition alone, with the input as their context. It
resolves to the change set the handlers received.

- The copy keeps the transition in its own change, next to whatever else was
  written to it: a later notification of the copy still shows it.
- Transitions on one copy run one at a time. A handler that dispatches again
  on the same copy fails with `ReentrantTransition`: give a follow-up
  transition a fresh copy.
- A refusal writes nothing. The state or the guard refuses with
  `IllegalTransition` or `GuardRejected`; a name the table lacks is
  `UnknownCommand`.
- A failing handler ends the dispatch. The state was already written: discard
  the copy to undo it.

## Handlers

A handler subscribes to a command's event with `@OnChange(orderFlow.pay)` and
receives a `ChangeContext` whose `change` is the transition's change set and
whose `context` is the command's input. It may return nothing, a Promise, a
generator or an Effect. Register the handlers with `@UseStateMachine`.

The registration notifies only its own handlers, and only a dispatch notifies
them. Handlers of `@UseChangeTracker` see the changes the application notifies
through the tracker, a dispatched transition included when the copy is
notified later.

```ts
@Module()
@UseStateMachine(orderFlow, { handlers: [ChargePayments] })
@UseChangeTracker({ handlers: [OrderAudit] })
class OrdersModule {}
```

Stack `@UseStateMachine` to register another machine. Each registration has
handlers of its own, and only its machine's dispatch notifies them:

```ts
@Module()
@UseStateMachine(orderFlow, { handlers: [ChargePayments] })
@UseStateMachine(refundFlow, { handlers: [RefundPayments] })
class OrdersModule {}
```

A dispatch notifies one transition at a time, so `@OnAllOf` cannot match
there; `UseStateMachine` rejects it.

## Options

`@UseStateMachine(machine, { handlers, verify? })` takes a machine from
`defineStateMachine` and plain options: it reads them when the module is
decorated.

| Option          | Effect                                                                                |
| --------------- | ------------------------------------------------------------------------------------- |
| `handlers`      | Handler classes; each declares `OnChange` for one of the machine's events.            |
| `verify`        | Rejects a state change that no path of the machine's commands leads along. See below. |
| `middleware`    | Middleware for the registration's handlers.                                           |
| `errorHandlers` | Handlers for a failure of one of these handlers.                                      |

Register a machine once, in the module that owns it. Other modules resolve it
with `serviceKey(orderFlow)`.

## Verify

With `verify: true`, the module's tracker handlers refuse a notified change
whose state field moved along no path of declared commands: a write that went
past dispatch. The refusal is an `IllegalTransition`, reported through the
change event's error handlers. The registrations of a module share one check:
it covers every machine registered with `verify: true`.

```ts
const copy = tracker.track(order); // draft
copy.status = "cancelled"; // no command leads there from draft
yield * tracker.notifyEffect([copy]); // fails the tracker's handlers
```

The check follows the graph, so a copy that went through `submit` and `pay`
passes when it is notified once, from `draft` to `paid`. A creation may start
in any state and a deletion ends in none. Guards are not replayed: the check
covers the graph, and dispatch covers the guards.

`verifyChange(change, machines)` is the same check for code that does not
notify: it returns the `IllegalTransition`, or `undefined`.

See the [`@efkit/state-machine` reference](/api/state-machine/).
