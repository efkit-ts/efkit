import type {
  ChangeContext,
  ChangeEvent,
  ChangeHandler,
  CompositeChangeContext,
  CompositeChangeHandler,
  JsonPointer,
  PointerValue,
  Tracked,
} from "@efkit/change-tracker";
import { ChangeSet, createChangeEvent } from "@efkit/change-tracker";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { OrderCancelled } from "./support/order-cancelled.js";
import { Order } from "./support/order.js";
import { track } from "./support/track.js";
import { UserEmailChanged } from "./support/user-email-changed.js";
import { user } from "./support/user-with-profile.js";
import { User } from "./support/user.js";

interface Audit {
  readonly actor: string;
}

const createEvent = createChangeEvent(User, (change) => change.has("/email"));

/** Reads `value` as `T`: the test type-checks only when `T` is assignable to it and from it. */
function exact<T>(value: T): T {
  return value;
}

const seen: unknown[] = [];

class EmailChanged implements ChangeHandler<User, Audit> {
  handle(context: ChangeContext<User, Audit>) {
    const change: ChangeSet<User> = exact(context.change);
    const matched: ChangeEvent<User> = exact(context.matched);
    const input: ChangeSet<User> = exact(context.input);
    const actor: string = exact(context.context.actor);
    seen.push(change, input, matched, actor, context.event.id, context.event.type);
    return Promise.resolve();
  }
}

class Cancelled implements CompositeChangeHandler {
  handle(context: CompositeChangeContext) {
    const userChange: ChangeSet<User> = exact(context.changes.get(UserEmailChanged));
    const orderChange: ChangeSet<Order> = exact(context.changes.get(OrderCancelled));
    seen.push(userChange, orderChange, context.context);
    return Effect.void;
  }
}

it("derives pointers and their values from the entity", () => {
  const tracked: Tracked<User> = track(user());
  tracked.$replace("/email", "new@example.com");
  tracked.$replace("/profile/city", "Tokyo");
  tracked.$replace("/updatedAt", new Date(1));
  tracked.$add("/tags/-", "x");
  tracked.$add("/tags/0", "x");
  tracked.$add("/role", "admin");
  tracked.$remove("/profile/nickname");
  tracked.$merge({ profile: { city: "San Francisco" }, tags: ["x"] });
  track(user(), { ignore: ["/profile", "/tags/0"] });
  track({ "a/b": 1 }).$replace("/a~1b", 2);
  const ignored: readonly JsonPointer<User>[] = [
    "/email",
    "/profile",
    "/profile/city",
    "/tags/-",
    "/updatedAt",
  ];
  const email: PointerValue<User, "/email"> = exact("new@example.com");
  const city: PointerValue<User, "/profile/city"> = exact("Tokyo");
  const tag: PointerValue<User, "/tags/0"> = exact("x");
  const at: PointerValue<User, "/updatedAt"> = exact(new Date(1));
  const snapshot: User | null = exact(tracked.$snapshot());
  const serialized: { readonly op: "create" | "update" | "delete"; readonly after: User | null } =
    exact(tracked.$serialize());
  const created: Tracked<User> = track<User>(null);
  const raised: boolean = exact(
    createEvent.predicate(
      new ChangeSet({ op: "update", before: user(), after: user(), patches: [] }),
    ),
  );

  expect(raised).toBe(false);
  void notTyped;
  return [
    ignored,
    email,
    city,
    tag,
    at,
    snapshot,
    serialized,
    created,
    raised,
    seen,
    new EmailChanged(),
    new Cancelled(),
  ];
});

/** What the types reject. It is never called: the compiler is the test. */
function notTyped(tracked: Tracked<User>): void {
  // @ts-expect-error an unknown path
  tracked.$replace("/emial", "x");
  // @ts-expect-error the value must fit the path
  tracked.$replace("/isActive", "yes");
  // @ts-expect-error a leaf has no children
  tracked.$replace("/email/x", "x");
  // @ts-expect-error an array takes its element type
  tracked.$add("/tags/-", 1);
  // @ts-expect-error `-` appends to an array only
  tracked.$add("/profile/-", {});
  // @ts-expect-error a merge takes a partial of the entity
  tracked.$merge({ emial: "x" });
  // @ts-expect-error a merge's nested value must fit
  tracked.$merge({ profile: { city: 1 } });
  // @ts-expect-error a method is not a path
  tracked.$remove("/label");
  // @ts-expect-error an ignored path must be one of the entity
  track(user(), { ignore: ["/nope"] });
  // @ts-expect-error a predicate reads typed paths
  createChangeEvent(User, (change) => change.has("/nope"));
  // @ts-expect-error a change set of unknown entity has no known path
  new ChangeSet<unknown>({ op: "update", before: user(), after: user() }).has("/email");
  // @ts-expect-error a path value is not any
  const notAny: PointerValue<User, "/email"> = exact(1);
  class Wrong implements ChangeHandler<User, Audit> {
    // @ts-expect-error a handler's context carries the caller's context type
    handle(_context: ChangeContext<User, { actor: number }>) {
      return Effect.void;
    }
  }
  void notAny;
  void Wrong;
}
