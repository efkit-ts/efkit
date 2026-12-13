import type {
  ChangeContext,
  ChangeHandler,
  Tracked,
  UseChangeTrackerOptions,
} from "@efkit/change-tracker";
import type { ModuleContext } from "@efkit/core/contracts";
import type { EventContext, EventErrorContext } from "@efkit/events";
import { createApplication } from "@efkit/app";
import {
  ChangeLifecycle,
  ChangeTrackerService,
  OnChange,
  UseChangeMiddleware,
  UseChangeTracker,
} from "@efkit/change-tracker";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventBus, Middleware, On, OnError, OnStage, UseEvents } from "@efkit/events";
import { Cause, Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import { withTracker } from "./support/application.js";
import { booting } from "./support/booting.js";
import { serviceFacts } from "./support/service-facts.js";
import { UserEmailChanged } from "./support/user-email-changed.js";
import { User } from "./support/user.js";

interface Audit {
  readonly actor: string;
}

const audit: Audit = { actor: "admin" };

/** The error a caller receives from a failed exit. */
const received = (exit: Exit.Exit<unknown, unknown>): unknown =>
  Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit.value;

const nameOf = (module: unknown): string => (module as { name: string }).name;

class Greeter {
  readonly hello = "hi";
}

describe("ChangeTrackerService registration", () => {
  it("resolves the tracker from the module's services and runs handlers of every result shape", async () => {
    const calls: string[] = [];
    const resolved: ChangeTrackerService[] = [];

    @OnChange(UserEmailChanged)
    class Shapes implements ChangeHandler<User, Audit> {
      async *handle(context: ChangeContext<User, Audit>) {
        const greeter = yield* serviceKey(Greeter, this);
        calls.push(`async generator:${greeter.hello}`);
        await Promise.resolve();
        void context;
      }
    }

    @OnChange(UserEmailChanged)
    class Promises implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("promise");
        return Promise.resolve();
      }
    }

    class UpdateUser {
      *execute(email: string) {
        const tracker = yield* serviceKey(ChangeTrackerService, this);
        resolved.push(tracker);
        const user = tracker.track(new User("u1", "old@example.com"));
        user.email = email;
        yield* tracker.notifyEffect([user], audit);
      }
    }

    @On("app:run")
    class Run {
      *handle() {
        const update = yield* serviceKey(UpdateUser, this);
        yield* update.execute("new@example.com");
      }
    }

    // The compiler emits these facts for classes that read a service through `serviceKey`.
    serviceFacts(Shapes, Greeter);
    serviceFacts(UpdateUser, ChangeTrackerService);
    serviceFacts(Run, UpdateUser);

    @Module()
    @UseLayer(UpdateUser)
    @UseLayer(Greeter)
    @UseEvents({ handlers: [Run] })
    @UseChangeTracker({ handlers: [Shapes, Promises] })
    class Root {
      onApplicationExecute(module: ModuleContext<UseChangeTrackerOptions>) {
        return Effect.andThen(
          module.get(EventBus).dispatchEffect("app:run"),
          Effect.sync(() => {
            expect(resolved).toEqual([module.get(ChangeTrackerService)]);
          }),
        );
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["async generator:hi", "promise"]);
  });

  it("runs ChangeLifecycle middleware around every handler", async () => {
    const events: string[] = [];

    @Middleware()
    class AuditTrail {
      @OnStage(ChangeLifecycle, "match")
      match(context: ChangeContext<User, Audit>) {
        events.push(`match:${context.change.after?.email}:${context.context.actor}`);
      }

      @OnStage(ChangeLifecycle, "notified")
      notified() {
        events.push("notified");
      }
    }

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle() {
        events.push("email");
      }
    }

    await withTracker({ handlers: [EmailChanged], middleware: [AuditTrail] }, (tracker) =>
      Effect.gen(function* () {
        const user = tracker.track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        yield* tracker.notifyEffect([user], audit);
        expect(events).toEqual(["match:new@example.com:admin", "email", "notified"]);
      }),
    );
  });

  it("runs the middleware the module's class declares for its change handlers, after the option's", async () => {
    const events: string[] = [];

    @Middleware()
    class First {
      @OnStage(ChangeLifecycle, "match")
      match() {
        events.push("option");
      }
    }

    @Middleware()
    class Second {
      @OnStage(ChangeLifecycle, "match")
      match(context: ChangeContext<User>) {
        events.push(`declared:${context.matched === UserEmailChanged}`);
      }

      @OnStage(ChangeLifecycle, "notified")
      notified() {
        events.push("declared:done");
      }
    }

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle() {
        events.push("handle");
      }
    }

    @Module()
    @UseChangeMiddleware(Second)
    @UseChangeTracker({ handlers: [EmailChanged], middleware: [First] })
    class Root {
      *onApplicationExecute(module: ModuleContext<UseChangeTrackerOptions>) {
        const user = module.get(ChangeTrackerService).track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        yield* module.get(ChangeTrackerService).notifyEffect([user], audit);
        expect(events).toEqual(["option", "declared:true", "handle", "declared:done"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(() => UseChangeMiddleware({} as never)).toThrow(TypeError);
  });

  it("nests a notified handler inside the event that asked for it", async () => {
    const seen: ChangeContext<User, Audit>[] = [];
    let tracker: ChangeTrackerService | undefined;
    let user: Tracked<User> | undefined;

    @OnChange(UserEmailChanged)
    class EmailChanged implements ChangeHandler<User, Audit> {
      handle(context: ChangeContext<User, Audit>) {
        seen.push(context);
      }
    }

    @On("app:notify")
    class Trigger {
      handle() {
        return tracker!.notifyEffect([user!], audit);
      }
    }

    @Module()
    @UseEvents({ handlers: [Trigger] })
    @UseChangeTracker({ handlers: [EmailChanged] })
    class Root {
      *onApplicationExecute(module: ModuleContext<UseChangeTrackerOptions>) {
        tracker = module.get(ChangeTrackerService);
        user = tracker.track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        yield* module.get(EventBus).dispatchEffect("app:notify");
        expect(seen).toHaveLength(1);

        const nested = seen[0]!;
        const parent = Object.getPrototypeOf(nested) as EventContext;
        expect(nested.parent).toBe(parent);
        expect(parent.event.subject).toBe("app:notify");
        expect(nested.event.causationid).toBe(parent.event.id);
        expect(nested.event.correlationid).toBe(parent.event.id);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("gives a registration that names a tracker token one that notifies its handlers only", async () => {
    const calls: string[] = [];
    const ordersTracker = createToken<ChangeTrackerService>("orders/tracker");

    @OnChange(UserEmailChanged)
    class UsersHandler implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("users");
      }
    }

    @OnChange(UserEmailChanged)
    class OrdersHandler implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("orders");
      }
    }

    class OrderService {
      *notify(user: Tracked<User>) {
        const tracker = yield* serviceKey(ordersTracker, this);
        yield* tracker.notifyEffect([user], audit);
      }
    }

    @On("app:run")
    class Run {
      *handle() {
        const orders = yield* serviceKey(OrderService, this);
        const tracker = yield* serviceKey(ChangeTrackerService, this);
        const user = tracker.track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        yield* orders.notify(user);
      }
    }

    // The compiler emits these facts for classes that read a service through `serviceKey`.
    serviceFacts(OrderService, ordersTracker);
    serviceFacts(Run, OrderService, ChangeTrackerService);

    @Module()
    @UseLayer(OrderService)
    @UseChangeTracker({ handlers: [OrdersHandler], tracker: ordersTracker })
    class OrdersModule {}

    @Module()
    @UseModule(OrdersModule)
    @UseEvents({ handlers: [Run] })
    @UseChangeTracker({ handlers: [UsersHandler] })
    class Root {
      onApplicationExecute(module: ModuleContext<UseChangeTrackerOptions>) {
        return Effect.gen(function* () {
          yield* module.get(EventBus).dispatchEffect("app:run");
          expect(calls).toEqual(["orders"]);

          const user = module.get(ChangeTrackerService).track(new User("u2", "old@example.com"));
          user.email = "new@example.com";
          yield* module.get(ChangeTrackerService).notifyEffect([user], audit);
          expect(calls).toEqual(["orders", "users"]);
        });
      }
    }
    await Effect.runPromise(createApplication(Root));
  });

  it("joins every registration without a token to the application's tracker, each handler in its own module", async () => {
    let failing = false;
    const calls: string[] = [];
    const errors: EventErrorContext[] = [];

    @OnChange(UserEmailChanged)
    class UsersHandler implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("users");
      }
    }

    @OnChange(UserEmailChanged)
    class OrdersHandler implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("orders");
        if (failing) {
          throw new Error("orders down");
        }
      }
    }

    @OnError(Error)
    class Report {
      handle(context: EventErrorContext) {
        errors.push(context);
      }
    }

    @Module()
    @UseChangeTracker({ handlers: [OrdersHandler], errorHandlers: [Report] })
    class OrdersModule {}

    @Module()
    @UseModule(OrdersModule)
    @UseChangeTracker({ handlers: [UsersHandler] })
    class Root {
      *onApplicationExecute(module: ModuleContext<UseChangeTrackerOptions>) {
        const user = module.get(ChangeTrackerService).track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        yield* module.get(ChangeTrackerService).notifyEffect([user], audit);
        expect(calls.sort()).toEqual(["orders", "users"]);

        failing = true;
        calls.length = 0;
        const exit = yield* Effect.exit(
          module.get(ChangeTrackerService).notifyEffect([user], audit),
        );
        expect(received(exit)).toMatchObject({ message: "orders down" });
        expect(
          errors.map((context) => [nameOf(context.module), context.event.source, context.step]),
        ).toEqual([["OrdersModule", "OrdersModule", "change.handle"]]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});

describe("UseChangeTracker", () => {
  it("rejects missing options and handlers that are not handler classes", () => {
    expect(() => UseChangeTracker()).toThrow(/UseChangeTracker requires options/);
    class H {
      handle() {}
    }
    expect(() => UseChangeTracker({ handlers: [H] })).not.toThrow();
    expect(() => UseChangeTracker({ handlers: {} } as never)).toThrow(TypeError);
    expect(() => UseChangeTracker({ handlers: [{}] } as never)).toThrow(TypeError);
  });

  it("rejects a registered handler without a declaration when the application starts", async () => {
    class Bare {
      handle() {}
    }
    @Module()
    @UseChangeTracker({ handlers: [Bare] })
    class Root {}
    await expect(booting(Root)).rejects.toThrow(
      "Bare is registered with @UseChangeTracker without @OnChange or @OnAllOf",
    );
  });

  it("joins two declarations on one module", async () => {
    const calls: string[] = [];

    @OnChange(UserEmailChanged)
    class First implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("first");
      }
    }

    @OnChange(UserEmailChanged)
    class Second implements ChangeHandler<User, Audit> {
      handle() {
        calls.push("second");
      }
    }

    @Module()
    @UseChangeTracker({ handlers: [Second] })
    @UseChangeTracker({ handlers: [First] })
    class Root {
      *onApplicationExecute(module: ModuleContext<UseChangeTrackerOptions>) {
        const user = module.get(ChangeTrackerService).track(new User("u1", "old@example.com"));
        user.email = "new@example.com";
        yield* module.get(ChangeTrackerService).notifyEffect([user], audit);
        expect(calls.sort()).toEqual(["first", "second"]);
      }
    }
    await Effect.runPromise(createApplication(Root));
  });
});
