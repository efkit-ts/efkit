import type {
  ChangeContext,
  ChangeHandler,
  CompositeChangeContext,
  CompositeChangeHandler,
  Tracked,
} from "@efkit/change-tracker";
import type { EventErrorContext } from "@efkit/events";
import { ChangeSet, ChangeTrackerService, OnAllOf, OnChange } from "@efkit/change-tracker";
import { OnError } from "@efkit/events";
import { Cause, Deferred, Effect, Exit, Fiber } from "effect";
import { describe, expect, it } from "vitest";
import { Admin } from "./support/admin.js";
import { withTracker } from "./support/application.js";
import { OrderCancelled } from "./support/order-cancelled.js";
import { Order } from "./support/order.js";
import { UserActivated } from "./support/user-activated.js";
import { UserEmailChanged } from "./support/user-email-changed.js";
import { User } from "./support/user.js";

interface Audit {
  readonly actor: string;
}

const audit: Audit = { actor: "admin" };

/** The error a caller receives from a failed exit. */
const received = (exit: Exit.Exit<unknown, unknown>): unknown =>
  Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit.value;

describe("ChangeTrackerService", () => {
  it("runs each handler for its matched events, one after another, in registration order", async () => {
    const calls: string[] = [];
    const seen: ChangeContext<User, Audit>[] = [];

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle(context: ChangeContext<User, Audit>) {
        seen.push(context);
        calls.push("email");
        return Effect.delay(
          Effect.sync(() => calls.push("email:done")),
          5,
        );
      }
    }

    @OnChange(UserActivated)
    @OnChange(UserEmailChanged)
    class Notifier implements ChangeHandler<User, Audit> {
      handle(context: ChangeContext<User, Audit>) {
        calls.push(`notifier:${context.matched === UserActivated ? "activated" : "email"}`);
      }
    }

    @OnChange(OrderCancelled)
    class Unused implements ChangeHandler<Order, Audit> {
      handle() {
        calls.push("order");
      }
    }

    await withTracker({ handlers: [EmailChanged, Notifier, Unused] }, (tracker, module) =>
      Effect.gen(function* () {
        const user = tracker.track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        user.isActive = true;
        yield* tracker.notifyEffect([user], audit);

        expect(calls).toEqual(["email", "email:done", "notifier:activated", "notifier:email"]);
        const first = seen[0];
        expect(first?.input).toBe(first?.change);
        expect(first?.change.after).toMatchObject({ email: "new@example.com", isActive: true });
        expect(first?.change.before).toMatchObject({ email: "old@example.com", isActive: false });
        expect(first?.context).toBe(audit);
        expect(first?.module).toBe(module.module);
        expect(first?.event.subject).toBe("EmailChanged");
        expect(first?.event.type).toBe("com.efkit.change.emailchanged");
        expect(first?.event.source).toBe(module.module.name);
        expect(first?.event.data).toBe(first?.change);
        expect(module.get(ChangeTrackerService)).toBe(tracker);
      }),
    );
  });

  it("runs an OnAllOf handler once when every event matched in the same batch", async () => {
    const seen: CompositeChangeContext<Audit>[] = [];

    @OnAllOf(UserEmailChanged, OrderCancelled)
    class Review implements CompositeChangeHandler<Audit> {
      handle(context: CompositeChangeContext<Audit>) {
        seen.push(context);
      }
    }

    @OnAllOf(UserEmailChanged, UserActivated)
    class Never implements CompositeChangeHandler<Audit> {
      handle() {
        seen.push({ ...({} as CompositeChangeContext<Audit>), context: { actor: "never" } });
      }
    }

    await withTracker({ handlers: [Review, Never] }, (tracker) =>
      Effect.gen(function* () {
        const user = tracker.track(new User("u1", "old@example.com"));
        const order = tracker.track(new Order("o1"));
        user.email = "new@example.com";
        order.status = "cancelled";
        yield* tracker.notifyEffect([user, order], audit);

        expect(seen).toHaveLength(1);
        const context = seen[0];
        expect(context?.input).toBe(context?.changes);
        expect(context?.context).toBe(audit);
        expect(context?.changes.size).toBe(2);
        expect(context?.changes.has(UserEmailChanged)).toBe(true);
        expect(context?.changes.has(UserActivated)).toBe(false);
        expect([...context!.changes.keys()]).toEqual([UserEmailChanged, OrderCancelled]);
        expect(context?.changes.get(UserEmailChanged).after).toMatchObject({
          email: "new@example.com",
        });
        expect(
          context?.changes.get(OrderCancelled).transition("/status", "pending", "cancelled"),
        ).toBe(true);
        expect(() => context!.changes.get(UserActivated)).toThrow(/did not match/);
      }),
    );
  });

  it("never combines the matches of separate notifications", async () => {
    let runs = 0;

    @OnAllOf(UserEmailChanged, OrderCancelled)
    class Review implements CompositeChangeHandler {
      handle() {
        runs++;
      }
    }

    await withTracker({ handlers: [Review] }, (tracker) =>
      Effect.gen(function* () {
        const user = tracker.track(new User("u1", "old@example.com"));
        const order = tracker.track(new Order("o1"));
        user.email = "new@example.com";
        yield* tracker.notifyEffect([user], audit);
        order.status = "cancelled";
        yield* Effect.promise(() => tracker.notify([order], audit));
        expect(runs).toBe(0);
      }),
    );
  });

  it("matches each event at most once per batch, with the first change that matched", async () => {
    const emails: (string | undefined)[] = [];

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle(context: ChangeContext<User, Audit>) {
        emails.push(context.change.after?.email);
      }
    }

    await withTracker({ handlers: [EmailChanged] }, (tracker) =>
      Effect.gen(function* () {
        const first = tracker.track(new User("u1", "old@example.com"));
        const second = tracker.track(new User("u2", "old@example.com"));
        first.email = "first@example.com";
        second.email = "second@example.com";
        yield* tracker.notifyEffect([second, first], audit);
        expect(emails).toEqual(["second@example.com"]);
      }),
    );
  });

  it("notifies nothing for an unchanged update, a pending creation or a change inside ignored paths", async () => {
    let runs = 0;

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle() {
        runs++;
      }
    }

    await withTracker({ handlers: [EmailChanged] }, (tracker) =>
      Effect.gen(function* () {
        const untouched = tracker.track(new User("u1", "old@example.com"));
        const pending = tracker.track<User>(null);
        const ignored = tracker.track(new User("u2", "old@example.com"), { ignore: ["/email"] });
        ignored.email = "ignored@example.com";
        yield* tracker.notifyEffect([untouched, pending, ignored], audit);
        expect(runs).toBe(0);

        const changed = tracker.track(new User("u3", "old@example.com"));
        changed.email = "changed@example.com";
        yield* tracker.notifyEffect([changed], audit);
        expect(runs).toBe(1);
      }),
    );
  });

  it("delivers a change set it is given as it is, with no tracked copy behind it", async () => {
    const emails: (string | undefined)[] = [];

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle(context: ChangeContext<User, Audit>) {
        emails.push(context.change.after?.email);
      }
    }

    await withTracker({ handlers: [EmailChanged] }, (tracker) =>
      Effect.gen(function* () {
        const stored = new ChangeSet({
          op: "update",
          before: new User("u1", "old@example.com"),
          after: new User("u1", "new@example.com"),
        });
        const unchanged = new ChangeSet({
          op: "update",
          before: stored.after,
          after: stored.after,
        });
        yield* tracker.notifyEffect([stored, unchanged], audit);
        expect(emails).toEqual(["new@example.com"]);
      }),
    );
  });

  it("matches an event by the entity class of the change, subclasses included", async () => {
    const ids: (string | undefined)[] = [];

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle(context: ChangeContext<User, Audit>) {
        ids.push(context.change.after?.id);
      }
    }

    await withTracker({ handlers: [EmailChanged] }, (tracker) =>
      Effect.gen(function* () {
        const admin = tracker.track(new Admin("a1", "old@example.com"));
        const order = tracker.track(new Order("o1"));
        const plain = tracker.track({ id: "p1", email: "old@example.com" });
        admin.email = "new@example.com";
        order.status = "cancelled";
        plain.email = "new@example.com";
        yield* tracker.notifyEffect([admin, order, plain], audit);
        expect(ids).toEqual(["a1"]);
      }),
    );
  });

  it("snapshots a batch when its Effect runs and keeps concurrent notifications apart", async () => {
    const seen: { email: string | undefined; store: unknown; actor: string }[] = [];
    const release = Deferred.makeUnsafe<void, never>();
    const entered = Deferred.makeUnsafe<void, never>();
    const reentered = Deferred.makeUnsafe<void, never>();

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle(context: ChangeContext<User, Audit>) {
        seen.push({
          email: context.change.after?.email,
          store: context.store,
          actor: context.context.actor,
        });
        // The first handler run waits: the second batch starts while it is suspended.
        return seen.length > 1
          ? Deferred.succeed(reentered, undefined)
          : Effect.andThen(Deferred.succeed(entered, undefined), () => Deferred.await(release));
      }
    }

    await withTracker({ handlers: [EmailChanged] }, (tracker) =>
      Effect.gen(function* () {
        const first = tracker.track(new User("u1", "old@example.com"));
        const second = tracker.track(new User("u2", "old@example.com"));
        first.email = "first@example.com";
        // The batch is taken when its Effect runs: this write precedes it and is seen.
        const batch = tracker.notifyEffect([first], { actor: "one" });
        first.email = "later@example.com";
        second.email = "second@example.com";

        const one = yield* Effect.forkChild(batch);
        yield* Deferred.await(entered);
        // The batch is taken and its handler suspended: this write is not seen.
        first.email = "unseen@example.com";
        const two = yield* Effect.forkChild(tracker.notifyEffect([second], { actor: "two" }));
        yield* Deferred.await(reentered);
        expect(seen).toHaveLength(2);
        yield* Deferred.succeed(release, undefined);
        yield* Fiber.await(one);
        yield* Fiber.await(two);

        expect(seen.map((item) => [item.email, item.actor])).toEqual([
          ["later@example.com", "one"],
          ["second@example.com", "two"],
        ]);
        expect(seen[0]?.store).not.toBe(seen[1]?.store);
      }),
    );
  });

  it("routes a handler failure through the module's error handlers, then to the caller with its identity", async () => {
    const failure = new Error("audit down");
    const calls: string[] = [];
    const errors: EventErrorContext[] = [];

    @OnChange(UserEmailChanged)
    class Failing implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("failing");
        throw failure;
      }
    }

    @OnChange(UserEmailChanged)
    class Later implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("later");
      }
    }

    @OnError(Error)
    class Report {
      handle(context: EventErrorContext) {
        errors.push(context);
      }
    }

    await withTracker({ handlers: [Failing, Later], errorHandlers: [Report] }, (tracker, module) =>
      Effect.gen(function* () {
        const user = tracker.track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        const exit = yield* Effect.exit(tracker.notifyEffect([user], audit));

        expect(received(exit)).toBe(failure);
        expect(calls).toEqual(["failing"]);
        expect(errors).toHaveLength(1);
        expect(errors[0]?.input).toBe(failure);
        expect(errors[0]?.step).toBe("change.handle");
        expect(errors[0]?.event.source).toBe(module.module.name);

        calls.length = 0;
        errors.length = 0;
        const rejected = yield* Effect.tryPromise({
          try: () => tracker.notify([user], audit),
          catch: (error) => error,
        }).pipe(Effect.flip);
        expect(rejected).toBe(failure);
        expect(calls).toEqual(["failing"]);
        expect(errors).toHaveLength(1);
      }),
    );
  });

  it("interrupts the running handler and skips the rest of the batch", async () => {
    const events: string[] = [];
    const waiting = Deferred.makeUnsafe<void, never>();

    @OnChange(UserEmailChanged)
    class Waiting implements ChangeHandler<User, Audit> {
      handle() {
        events.push("waiting");
        const never = Effect.andThen(Deferred.succeed(waiting, undefined), Effect.never);
        return Effect.onExit(never, () => Effect.sync(() => events.push("closed")));
      }
    }

    @OnChange(UserEmailChanged)
    class Later implements ChangeHandler<User, Audit> {
      handle() {
        events.push("later");
      }
    }

    await withTracker({ handlers: [Waiting, Later] }, (tracker) =>
      Effect.gen(function* () {
        const user = tracker.track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        const fiber = yield* Effect.forkChild(tracker.notifyEffect([user], audit));
        yield* Deferred.await(waiting);
        yield* Fiber.interrupt(fiber);
        expect(events).toEqual(["waiting", "closed"]);
      }),
    );
  });

  it("fails a notification handed an object track() did not return", async () => {
    await withTracker({ handlers: [] }, (tracker) =>
      Effect.gen(function* () {
        const exit = yield* Effect.exit(tracker.notifyEffect([{} as Tracked<object>], audit));
        expect(received(exit)).toMatchObject({
          name: "TypeError",
          message: "notify() takes the objects track() returned, or change sets",
        });
        const rejected = yield* Effect.tryPromise({
          try: () => tracker.notify([{} as Tracked<object>], audit),
          catch: (error) => error,
        }).pipe(Effect.flip);
        expect(rejected).toBeInstanceOf(TypeError);
      }),
    );
  });
});
