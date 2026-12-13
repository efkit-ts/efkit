import { ChangeSet, createChangeEvent, EventChangeSets } from "@efkit/change-tracker";
import { describe, expect, it } from "vitest";
import { OrderCancelled } from "./support/order-cancelled.js";
import { UserEmailChanged } from "./support/user-email-changed.js";
import { User } from "./support/user.js";

const userChange = new ChangeSet({
  op: "update",
  before: { id: "u1", email: "a" },
  after: { id: "u1", email: "b" },
  patches: [{ op: "replace", path: "/email", value: "b" }],
});
const orderChange = new ChangeSet({
  op: "update",
  before: { id: "o1" },
  after: { id: "o1" },
  patches: [],
});

const sets = () =>
  new EventChangeSets([
    [UserEmailChanged, userChange],
    [OrderCancelled, orderChange],
  ]);

describe("EventChangeSets", () => {
  it("reads each matched change set by its event, in the declared order", () => {
    const matched = sets();
    expect(matched.size).toBe(2);
    expect(matched.has(UserEmailChanged)).toBe(true);
    expect(matched.get(UserEmailChanged).before).toEqual({ id: "u1", email: "a" });
    expect(matched.get(OrderCancelled).before).toEqual({ id: "o1" });
    expect([...matched.keys()]).toEqual([UserEmailChanged, OrderCancelled]);
  });

  it("fails for an event that did not match", () => {
    const Unmatched = createChangeEvent(User, () => true);
    expect(sets().has(Unmatched)).toBe(false);
    expect(() => sets().get(Unmatched)).toThrow(/did not match/);
  });

  it("starts empty", () => {
    const empty = new EventChangeSets([]);
    expect(empty.size).toBe(0);
    expect([...empty.keys()]).toEqual([]);
    expect(empty.has(OrderCancelled)).toBe(false);
  });
});
