import type { ChangeContext, CompositeChangeContext } from "@efkit/change-tracker";
import type { MachineToken } from "@efkit/state-machine";
import { ChangeSet, EventChangeSets } from "@efkit/change-tracker";
import { defineStateMachine, verifyChange, VerifyTransitions } from "@efkit/state-machine";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { orderFlow } from "./support/order-flow.js";
import { Order } from "./support/order.js";

const machines: readonly MachineToken[] = [orderFlow];

function update<T extends object>(before: T, after: T): ChangeSet<T> {
  return new ChangeSet<T>({ op: "update", before, after });
}

async function settled(effect: Effect.Effect<unknown, unknown>): Promise<string> {
  return (await Effect.runPromise(Effect.exit(effect)))._tag;
}

describe("verifyChange", () => {
  it("accepts a declared pair and a path of declared pairs", () => {
    const pair = update(new Order("o1", "draft"), new Order("o1", "pending"));
    const path = update(new Order("o1", "draft"), new Order("o1", "completed"));
    expect(verifyChange(pair, machines)).toBeUndefined();
    expect(verifyChange(path, machines)).toBeUndefined();
  });

  it("reports a pair that no path leads along, and a removal of the field", () => {
    const bypass = update(new Order("o1", "cancelled"), new Order("o1", "paid"));
    expect(verifyChange(bypass, machines)).toMatchObject({
      _tag: "IllegalTransition",
      machine: "Order",
      field: "/status",
      from: "cancelled",
      to: "paid",
    });
    const removed = new Order("o1", "draft");
    Reflect.deleteProperty(removed, "status");
    expect(verifyChange(update(new Order("o1", "draft"), removed), machines)).toMatchObject({
      from: "draft",
      to: null,
    });
  });

  it("leaves a creation, a deletion and a change that does not touch the state field alone", () => {
    const create = new ChangeSet({
      op: "create",
      before: null,
      after: new Order("o1", "completed"),
    });
    const remove = new ChangeSet({ op: "delete", before: new Order("o1", "draft"), after: null });
    const renamed = update(new Order("o1", "draft"), new Order("o2", "draft"));
    for (const change of [create, remove, renamed]) {
      expect(verifyChange(change, machines)).toBeUndefined();
    }
  });

  it("checks only the machines of the change's entity class", () => {
    class Ticket {
      constructor(public status = "draft") {}
    }
    const ticketFlow = defineStateMachine(Ticket, "/status", {
      open: { from: "draft", to: "open" },
    });
    const ticket = update(new Ticket("draft"), new Ticket("done"));
    expect(verifyChange(ticket, [orderFlow, ticketFlow])).toMatchObject({
      machine: "Ticket",
      from: "draft",
      to: "done",
    });
    expect(verifyChange(ticket, [orderFlow])).toBeUndefined();
    expect(
      verifyChange(update(new Order("o1", "cancelled"), new Order("o1", "paid")), []),
    ).toBeUndefined();
  });
});

describe("VerifyTransitions", () => {
  const single = (change: ChangeSet<unknown>): ChangeContext<unknown, unknown> =>
    ({ input: change }) as ChangeContext<unknown, unknown>;
  const composite = (changes: EventChangeSets): CompositeChangeContext<unknown> =>
    ({ input: changes, changes }) as CompositeChangeContext<unknown>;
  const paid = update(new Order("o1", "pending"), new Order("o1", "paid"));
  const refunded = update(new Order("o1", "cancelled"), new Order("o1", "paid"));

  it("passes a handler's run for a legal change and fails it for an illegal one", async () => {
    const middleware = new VerifyTransitions();
    expect(await settled(middleware.verify(single(paid), machines))).toBe("Success");
    expect(await settled(middleware.verify(single(refunded), machines))).toBe("Failure");
  });

  it("checks every change set of a composite notification", async () => {
    const middleware = new VerifyTransitions();
    const legal = new EventChangeSets([[orderFlow.pay, paid]]);
    const mixed = new EventChangeSets([
      [orderFlow.pay, paid],
      [orderFlow.complete, refunded],
    ]);
    expect(await settled(middleware.verify(composite(legal), machines))).toBe("Success");
    expect(await settled(middleware.verify(composite(mixed), machines))).toBe("Failure");
  });
});
