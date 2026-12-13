import { defineStateMachine } from "@efkit/state-machine";
import { Order } from "./order.js";

/** The machine of the roadmap: a command per transition, one of them guarded by the payment amount. */
export const orderFlow = defineStateMachine(Order, "/status", {
  submit: { from: "draft", to: "pending" },
  pay: {
    from: "pending",
    to: "paid",
    guard: (order, input: { amount: number }) => order.reserved >= input.amount,
  },
  cancel: { from: ["pending", "paid"], to: "cancelled", guard: (order) => !order.shipped },
  complete: { from: "paid", to: "completed" },
});
