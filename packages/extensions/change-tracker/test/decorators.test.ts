import type { ChangeEvent, ChangeHandler, CompositeChangeHandler } from "@efkit/change-tracker";
import type { HandlerClass } from "@efkit/events";
import { ChangeSet, createChangeEvent, OnAllOf, OnChange } from "@efkit/change-tracker";
import { metadata } from "@efkit/core/extension";
import { describe, expect, it } from "vitest";
import type { HandlerPlan } from "../src/services/plan-handlers.js";
import { planHandlers } from "../src/services/plan-handlers.js";
import { OrderCancelled } from "./support/order-cancelled.js";
import { UserActivated } from "./support/user-activated.js";
import { UserEmailChanged } from "./support/user-email-changed.js";
import { User } from "./support/user.js";

class Owner {}

const plan = (...handlers: readonly HandlerClass[]): readonly HandlerPlan[] =>
  planHandlers(Owner, handlers, metadata);

const names = (handlers: readonly HandlerPlan[]): readonly (readonly string[])[] =>
  handlers.map(({ kind, events }) => [kind, ...events.map((event) => event.token.name)]);

describe("createChangeEvent", () => {
  it("returns a frozen event tied to its entity class and predicate", () => {
    const predicate = (change: ChangeSet<User>) => change.has("/email");
    const event = createChangeEvent(User, predicate);

    expect(event.name).toBe("User");
    expect(event.entity).toBe(User);
    const change = new ChangeSet({
      op: "update",
      before: new User("u1", "a"),
      after: new User("u1", "b"),
      patches: [],
    });
    expect(event.predicate(change)).toBe(predicate(change));
    expect(typeof event.id).toBe("symbol");
    expect(Object.isFrozen(event)).toBe(true);
  });

  it("gives every event its own identity, whatever its class and predicate", () => {
    const predicate = (change: ChangeSet<User>) => change.has("/email");
    expect(createChangeEvent(User, predicate).id).not.toBe(createChangeEvent(User, predicate).id);
  });

  it("rejects anything but an entity class and a predicate", () => {
    expect(() =>
      createChangeEvent(User, undefined as unknown as (change: ChangeSet<User>) => boolean),
    ).toThrow(/predicate/);
    expect(() => createChangeEvent({} as unknown as typeof User, () => true)).toThrow(
      /entity class/,
    );
  });
});

describe("OnChange and OnAllOf", () => {
  it("list the events of a stacked handler top-down", () => {
    @OnChange(UserEmailChanged)
    @OnChange(UserActivated)
    class Notifier implements ChangeHandler<User> {
      handle() {}
    }
    expect(plan(Notifier)[0]?.events.map((event) => event.token)).toEqual([
      UserEmailChanged,
      UserActivated,
    ]);
    expect(plan(Notifier)[0]?.kind).toBe("event");
  });

  it("list an OnAllOf handler as a composite", () => {
    @OnAllOf(UserEmailChanged, OrderCancelled)
    class Review implements CompositeChangeHandler {
      handle() {}
    }
    expect(names(plan(Review))).toEqual([["composite", "User", "Order"]]);
  });

  it("share one planned event between the handlers that declare it", () => {
    @OnAllOf(UserEmailChanged, OrderCancelled)
    class Review implements CompositeChangeHandler {
      handle() {}
    }
    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User> {
      handle() {}
    }
    const [composite, single] = plan(Review, EmailChanged);
    expect(single?.events[0]).toBe(composite?.events[0]);
    expect(composite?.owner).toBe(Owner);
    const token = composite?.events[0];
    expect(token?.entity).toBe(User);
    expect(
      token?.matches(
        new ChangeSet({
          op: "update",
          before: new User("u1", "a"),
          after: new User("u1", "b"),
          patches: [{ op: "replace", path: "/email", value: "b" }],
        }),
      ),
    ).toBe(true);
  });

  it("rejects a handler without a declaration when its module registers it", () => {
    class Bare {
      handle() {}
    }
    expect(() => plan(Bare)).toThrow(
      /Bare is registered with @UseChangeTracker without @OnChange or @OnAllOf/,
    );
  });

  it("rejects a value that is not a change event", () => {
    expect(() => OnChange({} as ChangeEvent<User>)).toThrow(TypeError);
    expect(() => OnAllOf({} as ChangeEvent<never>, OrderCancelled)).toThrow(TypeError);
  });

  it("rejects the same event twice on one handler", () => {
    expect(() => {
      @OnChange(UserEmailChanged)
      @OnChange(UserEmailChanged)
      class Twice {
        handle() {}
      }
      return Twice;
    }).toThrow(/Twice already declares the change event User/);
    expect(() => OnAllOf(UserEmailChanged, UserEmailChanged)).toThrow(/distinct change events/);
  });

  it("rejects a handler that reacts to single events and to all of them", () => {
    expect(() => {
      @OnAllOf(UserEmailChanged, OrderCancelled)
      @OnChange(UserActivated)
      class Mixed {
        handle() {}
      }
      return Mixed;
    }).toThrow(/not both/);
    expect(() => {
      @OnChange(UserActivated)
      @OnAllOf(UserEmailChanged, OrderCancelled)
      class Mixed {
        handle() {}
      }
      return Mixed;
    }).toThrow(/not both/);
  });

  it("rejects a second OnAllOf", () => {
    expect(() => {
      @OnAllOf(UserEmailChanged, OrderCancelled)
      @OnAllOf(UserEmailChanged, UserActivated)
      class Twice {
        handle() {}
      }
      return Twice;
    }).toThrow(/Twice declares @OnAllOf twice/);
  });
});
