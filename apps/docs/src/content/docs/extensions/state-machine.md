---
title: State machine
description: Run guarded commands on a tracked copy and notify the handlers of each transition.
---

`@efkit/state-machine` defines a machine from a plain table of commands. A
command checks the state of a [tracked copy](/extensions/change-tracker/),
runs its guard, writes the next state and notifies the handlers of that one
transition.

## Define a machine

```ts
import { defineStateMachine } from "@efkit/state-machine";

const orderFlow = defineStateMachine(Order, "/status", {
  submit: { from: "draft", to: "pending" },
  pay: {
    from: "pending",
    to: "paid",
    guard: (order, input: { amount: number }) => order.reserved >= input.amount,
  },
  cancel: { from: ["pending", "paid"], to: "cancelled", guard: (order) => !order.shipped },
});
```

The definition is the token to resolve the machine with, and it carries the
event of each command, such as `orderFlow.pay`. `transition` is typed from the
table, so an unknown command or a missing input does not compile.

A guard is a pure `(entity, input) => boolean`. It reads a copy of the entity
and returns at once: work that needs a service or an Effect belongs in a
handler.

## Dispatch and react

```ts
import type { ChangeHandler, ChangeContext } from "@efkit/change-tracker";
import { ChangeTrackerService, OnChange } from "@efkit/change-tracker";
import { UseStateMachine } from "@efkit/state-machine";

@OnChange(orderFlow.pay)
class ChargePayments implements ChangeHandler<Order, { amount: number }> {
  handle(context: ChangeContext<Order, { amount: number }>) {
    // `payments` is an application service.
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
@UseStateMachine(orderFlow, { handlers: [ChargePayments] })
class OrdersModule {}
```

A dispatch notifies only the handlers registered with the machine, with the
command's input as their context. Handlers of `@UseChangeTracker` are notified
only by the application, so the two sets stay apart.

- A refusal writes nothing: `IllegalTransition` for a state the command does
  not leave, `GuardRejected` when the guard refuses, `UnknownCommand` for a
  name the table lacks.
- Transitions on one copy run one at a time. A handler that dispatches again
  on the same copy fails with `ReentrantTransition`.
- A failing handler ends the dispatch after the state was written: discard the
  copy to undo it.

Stack the decorator to register another machine. Each registration has
handlers of its own, and only its machine's dispatch notifies them:

```ts
@Module()
@UseStateMachine(orderFlow, { handlers: [ChargePayments] })
@UseStateMachine(refundFlow, { handlers: [RefundPayments] })
class OrdersModule {}
```

## Verify changes made past dispatch

With `verify: true`, the module's tracker handlers refuse a notified change
whose state moved along no path of declared commands. The refusal is an
`IllegalTransition`, reported through the change event's error handlers. The
registrations of a module share one check: it covers every machine registered
with `verify: true`.

```ts
@UseStateMachine(orderFlow, { handlers: [ChargePayments], verify: true })
```

A copy that went through several transitions passes when it is notified once.
`verifyChange(change, machines)` runs the same check without notifying.

See the [`@efkit/state-machine` reference](/api/state-machine/).
