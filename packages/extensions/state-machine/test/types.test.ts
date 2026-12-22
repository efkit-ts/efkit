import type { ChangeEvent, ChangeSet, Tracked } from "@efkit/change-tracker";
import type { MachineToken, UseStateMachineOptions } from "@efkit/state-machine";
import { serviceKey } from "@efkit/core";
import { defineStateMachine, UseStateMachine, verifyChange } from "@efkit/state-machine";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { orderFlow } from "./support/order-flow.js";
import { Order } from "./support/order.js";

/** Reads `value` as `T`: the test type-checks only when `T` is assignable to it and from it. */
function exact<T>(value: T): T {
  return value;
}

it("derives commands, inputs and tokens from the definition", () => {
  const flow = new orderFlow({ tracker: null as never });
  const copy = null as unknown as Tracked<Order>;
  const submitted: Effect.Effect<ChangeSet<Order>, unknown> = flow.transition("submit", copy);
  const paid: Effect.Effect<ChangeSet<Order>, unknown> = flow.transition("pay", copy, {
    amount: 1,
  });
  const cancelled: Effect.Effect<ChangeSet<Order>, unknown> = flow.transition("cancel", copy);
  const token: ChangeEvent<Order> = orderFlow.pay;
  const machine: MachineToken = orderFlow;
  const registration: UseStateMachineOptions = { handlers: [], verify: true };
  const reachable = serviceKey(orderFlow);
  const states: Effect.Effect<string | undefined, unknown> = flow
    .transition("complete", copy)
    .pipe(Effect.map((change) => change.after?.status));
  const definition = exact(defineStateMachine);

  expect(reachable).toBeDefined();
  void notTyped;
  return [
    submitted,
    paid,
    cancelled,
    token,
    machine,
    registration,
    reachable,
    states,
    verifyChange,
    definition,
  ];
});

/** What the types reject. It is never called: the compiler is the test. */
function notTyped(copy: Tracked<Order>): void {
  const flow = new orderFlow({ tracker: null as never });
  // @ts-expect-error no command with that name
  const command: unknown = flow.transition("refund", copy);
  // @ts-expect-error a guarded command takes the input its guard reads
  const input: unknown = flow.transition("pay", copy);
  // @ts-expect-error the input must fit the guard's input
  const amount: unknown = flow.transition("pay", copy, { amount: "1" });
  // @ts-expect-error an unguarded command takes no input
  const extra: unknown = flow.transition("submit", copy, { amount: 1 });
  // @ts-expect-error the copy must be a copy of the machine's entity
  const other: unknown = flow.transition("submit", { id: "u1" } as Tracked<{ id: string }>);
  // @ts-expect-error no command with that name
  void orderFlow.refund;
  // @ts-expect-error the state field must be one of the entity
  defineStateMachine(Order, "/nope", { go: { from: "a", to: "b" } });
  defineStateMachine(Order, "/status", {
    go: {
      from: "a",
      to: "b",
      // @ts-expect-error a guard reads the entity
      guard: (order) => order.nope,
    },
  });
  class Invoice {
    id = "i1";
    state: "open" | "sealed" = "open";
  }
  // @ts-expect-error a command writes a state the field can hold
  defineStateMachine(Invoice, "/state", { seal: { from: "open", to: "done" } });
  // @ts-expect-error a command leaves a state the field can hold
  defineStateMachine(Invoice, "/state", { seal: { from: ["open", "paid"], to: "sealed" } });
  const sealed = defineStateMachine(Invoice, "/state", {
    seal: { from: "open", to: "sealed" },
  });
  // @ts-expect-error a command is one the definition declares
  void sealed.reopen;
  // @ts-expect-error a copy of another entity
  sealed.transition("seal", copy);
  // @ts-expect-error the machine comes first: the options name no machines
  UseStateMachine({ machines: [orderFlow], handlers: [] });
  // @ts-expect-error a registration names its handlers
  UseStateMachine(orderFlow);
  void [command, input, amount, extra, other];
}
