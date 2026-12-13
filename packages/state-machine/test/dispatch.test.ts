import type { ChangeSet, Tracked } from "@efkit/change-tracker";
import type { MachineToken } from "@efkit/state-machine";
import { ChangeSet as Set, ChangeTrackerService } from "@efkit/change-tracker";
import {
  defineStateMachine,
  GuardRejected,
  IllegalTransition,
  ReentrantTransition,
  UnknownCommand,
} from "@efkit/state-machine";
import { Effect, Exit } from "effect";
import { Cause } from "effect";
import { describe, expect, it } from "vitest";
import type { SpyTracker } from "./support/spy-tracker.js";
import { orderFlow } from "./support/order-flow.js";
import { Order } from "./support/order.js";
import { spyTracker } from "./support/spy-tracker.js";

type Settled<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: unknown };

async function settle<A>(effect: Effect.Effect<A, unknown>): Promise<Settled<A>> {
  const exit = await Effect.runPromise(Effect.exit(effect));
  return Exit.isSuccess(exit)
    ? { ok: true, value: exit.value }
    : { ok: false, error: Cause.squash(exit.cause) };
}

async function refusal(effect: Effect.Effect<unknown, unknown>): Promise<unknown> {
  const settled = await settle(effect);
  expect(settled.ok).toBe(false);
  return settled.ok ? undefined : settled.error;
}

/** A definition bound to a tracker that records what it notifies. */
function build<M extends MachineToken>(
  definition: M,
  spy = spyTracker(),
): { readonly spy: SpyTracker; readonly flow: InstanceType<M> } {
  return { spy, flow: new definition({ tracker: spy.tracker }) as InstanceType<M> };
}

const tracking = new ChangeTrackerService([]);

const order = (status = "draft", reserved = 0): Tracked<Order> => {
  const created = new Order("o1", status);
  created.reserved = reserved;
  return tracking.track(created);
};

describe("defineStateMachine", () => {
  it("returns the machine's token with the event of each command", () => {
    expect(orderFlow.name).toBe("OrderStateMachine");
    expect(orderFlow.entity).toBe(Order);
    expect(orderFlow.field).toBe("/status");
    expect(orderFlow.events).toEqual([
      orderFlow.submit,
      orderFlow.pay,
      orderFlow.cancel,
      orderFlow.complete,
    ]);
    expect(orderFlow.pairs).toEqual([
      ["draft", "pending"],
      ["pending", "paid"],
      ["pending", "cancelled"],
      ["paid", "cancelled"],
      ["paid", "completed"],
    ]);
    const change = new Set({
      op: "update",
      before: new Order("o1", "pending"),
      after: new Order("o1", "cancelled"),
    });
    expect(orderFlow.cancel.predicate(change)).toBe(true);
    expect(orderFlow.pay.predicate(change)).toBe(false);
    expect(orderFlow.cancel.id).not.toBe(orderFlow.pay.id);
  });

  it.each([
    ["an entity that is not a class", [undefined, "/status", { go: { from: "a", to: "b" } }]],
    ["a field that is not a JSON Pointer", [Order, "status", { go: { from: "a", to: "b" } }]],
    ["the root as the state field", [Order, "/", { go: { from: "a", to: "b" } }]],
    ["commands that are not an object", [Order, "/status", []]],
    ["no command", [Order, "/status", {}]],
    ["a command that leaves no state", [Order, "/status", { go: { from: [], to: "b" } }]],
    ["a command that leaves nothing", [Order, "/status", { go: { to: "b" } }]],
    ["a command that writes no state", [Order, "/status", { go: { from: "a" } }]],
    [
      "a command that writes the state it leaves",
      [Order, "/status", { go: { from: "a", to: "a" } }],
    ],
    [
      "a command that leaves the state it writes among others",
      [Order, "/status", { go: { from: ["a", "b"], to: "b" } }],
    ],
    [
      "a guard that is not a function",
      [Order, "/status", { go: { from: "a", to: "b", guard: true } }],
    ],
  ])("rejects %s", (_name, args) => {
    const define = defineStateMachine as (...values: unknown[]) => unknown;
    expect(() => define(...args)).toThrow(TypeError);
  });
});

describe("transition", () => {
  it("writes the state and notifies the registration of that change alone, with the input as context", async () => {
    const { flow, spy } = build(orderFlow);
    const copy = order("pending", 100);
    copy.reserved = 50;

    const settled = await settle(flow.transition("pay", copy, { amount: 40 }));

    expect(settled.ok).toBe(true);
    const change: ChangeSet<Order> | undefined = settled.ok ? settled.value : undefined;
    expect(copy.status).toBe("paid");
    expect(spy.notified).toHaveLength(1);
    expect(spy.notified[0]?.context).toEqual({ amount: 40 });
    expect(spy.notified[0]?.changes).toEqual([change]);
    expect(change?.before).toMatchObject({ status: "pending", reserved: 50 });
    expect(change?.after).toMatchObject({ status: "paid", reserved: 50 });
    expect(change?.patches.map((patch) => patch.path)).toEqual(["/status"]);
    // The caller's own write stays in the copy's change, next to the transition.
    expect(copy.$change.toJsonPatches().map((patch) => patch.path)).toEqual([
      "/reserved",
      "/status",
    ]);
  });

  it("takes several states a command leaves, and no input when the command has no guard", async () => {
    const { flow, spy } = build(orderFlow);
    const first = order("pending");
    const second = order("paid");
    await settle(flow.transition("cancel", first));
    await settle(flow.transition("cancel", second));
    await settle(flow.transition("submit", order()));
    expect(spy.notified.map((item) => item.context)).toEqual([undefined, undefined, undefined]);
    expect([first.status, second.status]).toEqual(["cancelled", "cancelled"]);
  });

  it("chains transitions as a sequence of notifications, each of one transition", async () => {
    const { flow, spy } = build(orderFlow);
    const copy = order("draft", 5);
    await settle(flow.transition("submit", copy));
    await settle(flow.transition("pay", copy, { amount: 1 }));
    await settle(flow.transition("complete", copy));
    const states = (change: ChangeSet<unknown>) => [
      (change.before as Order | null)?.status,
      (change.after as Order | null)?.status,
    ];
    expect(spy.notified.map((item) => item.changes.map(states))).toEqual([
      [["draft", "pending"]],
      [["pending", "paid"]],
      [["paid", "completed"]],
    ]);
  });

  it("refuses a state the command does not leave, before anything is written", async () => {
    const { flow, spy } = build(orderFlow);
    const copy = order("draft");
    expect(await refusal(flow.transition("pay", copy, { amount: 1 }))).toMatchObject({
      _tag: "IllegalTransition",
      machine: "Order",
      field: "/status",
      command: "pay",
      from: "draft",
      to: "paid",
      expected: ["pending"],
    });
    expect(copy.status).toBe("draft");
    expect(copy.$isDirty).toBe(false);
    expect(spy.notified).toHaveLength(0);
  });

  it("refuses a command the machine does not define", async () => {
    const { flow, spy } = build(orderFlow);
    expect(await refusal(flow.transition("refund" as "submit", order()))).toMatchObject({
      _tag: "UnknownCommand",
      machine: "Order",
      command: "refund",
    });
    expect(spy.notified).toHaveLength(0);
  });

  it("lets the guard refuse, and hands it a copy it cannot write through", async () => {
    const { flow, spy } = build(orderFlow);
    const copy = order("pending", 10);
    expect(await refusal(flow.transition("pay", copy, { amount: 40 }))).toMatchObject({
      _tag: "GuardRejected",
      machine: "Order",
      command: "pay",
      from: "pending",
      to: "paid",
    });
    expect(copy.status).toBe("pending");
    expect(copy.$isDirty).toBe(false);
    expect(spy.notified).toHaveLength(0);

    let seen: Readonly<Order> | undefined;
    const guarded = defineStateMachine(Order, "/status", {
      go: {
        from: "draft",
        to: "done",
        guard: (entity) => {
          seen = entity;
          return entity.id === "o1";
        },
      },
    });
    const other = build(guarded);
    const fresh = tracking.track(new Order("o1"));
    await settle(other.flow.transition("go", fresh));
    expect(seen).toBeInstanceOf(Order);
    expect(seen?.status).toBe("draft");
    expect(fresh.status).toBe("done");
  });

  it("fails with the guard's own error when it throws, and writes nothing", async () => {
    const failure = new Error("guard down");
    const guarded = defineStateMachine(Order, "/status", {
      go: {
        from: "draft",
        to: "done",
        guard: () => {
          throw failure;
        },
      },
    });
    const { flow, spy } = build(guarded);
    const copy = order();
    expect(await refusal(flow.transition("go", copy))).toBe(failure);
    expect(copy.status).toBe("draft");
    expect(spy.notified).toHaveLength(0);
  });

  it("rejects a dispatch on a copy whose transition is being notified, and takes one on another copy", async () => {
    const copy = order("draft", 5);
    const spy = spyTracker();
    const { flow } = build(orderFlow, spy);
    const attempts: Promise<Settled<ChangeSet<Order>>>[] = [];
    // The first notification only: the next one is the fresh copy's own.
    spy.onNotify = () => {
      spy.onNotify = undefined;
      attempts.push(settle(flow.transition("pay", copy, { amount: 1 })));
      attempts.push(settle(flow.transition("pay", order("pending", 5), { amount: 1 })));
      return Effect.void;
    };

    await settle(flow.transition("submit", copy));
    const [reentrant, fresh] = await Promise.all(attempts);
    expect(reentrant?.ok).toBe(false);
    expect(reentrant && !reentrant.ok ? reentrant.error : undefined).toMatchObject({
      _tag: "ReentrantTransition",
      machine: "Order",
      command: "pay",
    });
    expect(fresh?.ok).toBe(true);
    expect(copy.status).toBe("pending");
    expect([GuardRejected, IllegalTransition, ReentrantTransition, UnknownCommand]).toHaveLength(4);
  });

  it("refuses a copy that has no entity yet", async () => {
    const { flow, spy } = build(orderFlow);
    const pending = tracking.track<Order>(null);

    expect(await refusal(flow.transition("pay", pending, { amount: 1 }))).toMatchObject({
      _tag: "IllegalTransition",
      from: null,
    });
    expect(pending.$change.state).toBe("pending-create");
    expect(spy.notified).toHaveLength(0);
  });
});
