import type { ChangeContext, ChangeHandler, Tracked } from "@efkit/change-tracker";
import type { UseChangeTrackerOptions } from "@efkit/change-tracker";
import type { ModuleContext } from "@efkit/core/contracts";
import type { EventErrorContext } from "@efkit/events";
import type { UseStateMachineOptions } from "@efkit/state-machine";
import { createApplication } from "@efkit/app";
import { ChangeTrackerService, OnChange, OnAllOf, UseChangeTracker } from "@efkit/change-tracker";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventBus, On, OnError, UseEvents } from "@efkit/events";
import { IllegalTransition, ReentrantTransition, UseStateMachine } from "@efkit/state-machine";
import { Cause, Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import { orderFlow } from "./support/order-flow.js";
import { OrderStatusChanged } from "./support/order-status-changed.js";
import { Order } from "./support/order.js";
import { serviceFacts } from "./support/service-facts.js";
import { ticketFlow } from "./support/ticket-flow.js";
import { TicketStatusChanged } from "./support/ticket-status-changed.js";
import { Ticket } from "./support/ticket.js";

interface Payment {
  readonly amount: number;
}

/** The error a caller receives from a failed exit. */
const received = (exit: Exit.Exit<unknown, unknown>): unknown =>
  Exit.isFailure(exit) ? Cause.squash(exit.cause) : exit.value;

/** Boots `Root` and lets it fail, as a mistake in its declarations should. */
const booting = (Root: new () => unknown): Promise<void> =>
  Effect.runPromise(createApplication(Root));

describe("UseStateMachine", () => {
  it("resolves a machine with serviceKey and notifies its handlers of each transition, with the input as context", async () => {
    const calls: string[] = [];

    @OnChange(orderFlow.pay)
    class Charge implements ChangeHandler<Order, Payment> {
      async *handle(context: ChangeContext<Order, Payment>) {
        await Promise.resolve();
        calls.push(
          `charge:${context.change.after?.status}:${context.context.amount}:${context.matched === orderFlow.pay}`,
        );
      }
    }

    @OnChange(orderFlow.pay)
    class Receipt implements ChangeHandler<Order, Payment> {
      handle(context: ChangeContext<Order, Payment>) {
        calls.push(`receipt:${context.event.subject}`);
        return Effect.void;
      }
    }

    @OnChange(orderFlow.submit)
    class Queue implements ChangeHandler<Order> {
      handle() {
        calls.push("queue");
        return Promise.resolve();
      }
    }

    class Orders {
      *place(order: Tracked<Order>, amount: number) {
        const flow = yield* serviceKey(orderFlow, this);
        yield* flow.transition("submit", order);
        return yield* flow.transition("pay", order, { amount });
      }
    }

    @On("app:run")
    class Run {
      *handle() {
        const tracker = yield* serviceKey(ChangeTrackerService, this);
        const orders = yield* serviceKey(Orders, this);
        const order = tracker.track(new Order("o1", "draft", 10));
        const change = yield* orders.place(order, 4);
        expect(order.status).toBe("paid");
        expect(change.transition("/status", "pending", "paid")).toBe(true);
        expect(change.after).toMatchObject({ status: "paid" });
      }
    }

    // The compiler emits these facts for classes that read a service through `serviceKey`.
    serviceFacts(Run, ChangeTrackerService, Orders);
    serviceFacts(Orders, orderFlow);

    @Module()
    @UseLayer(Orders)
    @UseStateMachine(orderFlow, { handlers: [Charge, Receipt, Queue] })
    class OrdersModule {}

    @Module()
    @UseModule(OrdersModule)
    @UseEvents({ handlers: [Run] })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module.get(EventBus).dispatchEffect("app:run");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["queue", "charge:paid:4:true", "receipt:Receipt"]);
  });

  it("keeps the machine's handlers and the tracker's apart", async () => {
    const calls: string[] = [];

    @OnChange(orderFlow.pay)
    class Charge implements ChangeHandler<Order, Payment> {
      handle() {
        calls.push("machine");
      }
    }

    @OnChange(OrderStatusChanged)
    class Audit implements ChangeHandler<Order> {
      handle(context: ChangeContext<Order>) {
        calls.push(`tracker:${context.change.after?.status}`);
      }
    }

    @On("app:run")
    class Run {
      *handle() {
        const tracker = yield* serviceKey(ChangeTrackerService, this);
        const flow = yield* serviceKey(orderFlow, this);
        const order = tracker.track(new Order("o1", "pending", 10));
        yield* flow.transition("pay", order, { amount: 1 });
        // A write past dispatch, notified through the tracker, reaches the tracker's handlers only.
        order.status = "cancelled";
        yield* tracker.notifyEffect([order], undefined);
      }
    }

    serviceFacts(Run, ChangeTrackerService, orderFlow);

    @Module()
    @UseStateMachine(orderFlow, { handlers: [Charge] })
    @UseChangeTracker({ handlers: [Audit] })
    @UseEvents({ handlers: [Run] })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module.get(EventBus).dispatchEffect("app:run");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["machine", "tracker:cancelled"]);
  });

  it("registers a second machine with handlers of its own, each notified by its machine's dispatch", async () => {
    const calls: string[] = [];

    @OnChange(orderFlow.pay)
    class Charge implements ChangeHandler<Order, Payment> {
      handle() {
        calls.push("charge");
      }
    }

    @OnChange(ticketFlow.open)
    class Open implements ChangeHandler<Ticket> {
      handle() {
        calls.push("open");
      }
    }

    @On("app:run")
    class Run {
      *handle() {
        const tracker = yield* serviceKey(ChangeTrackerService, this);
        const orders = yield* serviceKey(orderFlow, this);
        const tickets = yield* serviceKey(ticketFlow, this);
        yield* tickets.transition("open", tracker.track(new Ticket()));
        yield* orders.transition("pay", tracker.track(new Order("o1", "pending", 10)), {
          amount: 1,
        });
      }
    }

    serviceFacts(Run, ChangeTrackerService, orderFlow, ticketFlow);

    @Module()
    @UseStateMachine(orderFlow, { handlers: [Charge] })
    @UseStateMachine(ticketFlow, { handlers: [Open] })
    @UseEvents({ handlers: [Run] })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module.get(EventBus).dispatchEffect("app:run");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(calls).toEqual(["open", "charge"]);
  });

  it("routes a handler failure through the registration's error handlers, then to the dispatcher", async () => {
    const failure = new Error("charge failed");
    const errors: EventErrorContext[] = [];

    @OnChange(orderFlow.pay)
    class Failing implements ChangeHandler<Order, Payment> {
      handle() {
        throw failure;
      }
    }

    @OnError(Error)
    class Report {
      handle(context: EventErrorContext) {
        errors.push(context);
      }
    }

    @On("app:run")
    class Run {
      *handle() {
        const tracker = yield* serviceKey(ChangeTrackerService, this);
        const flow = yield* serviceKey(orderFlow, this);
        const order = tracker.track(new Order("o1", "pending", 10));
        const exit = yield* Effect.exit(flow.transition("pay", order, { amount: 1 }));
        expect(received(exit)).toBe(failure);
        // The state was written before the handler ran: the caller discards the copy to undo it.
        expect(order.status).toBe("paid");
      }
    }

    serviceFacts(Run, ChangeTrackerService, orderFlow);

    @Module()
    @UseStateMachine(orderFlow, { handlers: [Failing], errorHandlers: [Report] })
    @UseEvents({ handlers: [Run] })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module.get(EventBus).dispatchEffect("app:run");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(errors.map((context) => [context.input, context.step, context.event.source])).toEqual([
      [failure, "change.handle", "Root"],
    ]);
  });

  it("rejects a transition a handler dispatches on the copy it was notified of", async () => {
    let reentrant: unknown;
    // A handler that holds the caller's tracked copy, as a request-scoped holder would.
    let held: Tracked<Order> | undefined;

    @OnChange(orderFlow.submit)
    class Again implements ChangeHandler<Order> {
      *handle() {
        const flow = yield* serviceKey(orderFlow, this);
        const exit = yield* Effect.exit(flow.transition("pay", held!, { amount: 1 }));
        reentrant = received(exit);
      }
    }

    @On("app:run")
    class Run {
      *handle() {
        const tracker = yield* serviceKey(ChangeTrackerService, this);
        const flow = yield* serviceKey(orderFlow, this);
        held = tracker.track(new Order("o1", "draft", 10));
        yield* flow.transition("submit", held);
        expect(held.status).toBe("pending");
      }
    }

    serviceFacts(Again, orderFlow);
    serviceFacts(Run, ChangeTrackerService, orderFlow);

    @Module()
    @UseStateMachine(orderFlow, { handlers: [Again] })
    @UseEvents({ handlers: [Run] })
    class Root {
      onApplicationExecute(module: ModuleContext) {
        return module.get(EventBus).dispatchEffect("app:run");
      }
    }
    await Effect.runPromise(createApplication(Root));
    expect(reentrant).toBeInstanceOf(ReentrantTransition);
  });

  describe("verify", () => {
    function registration(verify: boolean, calls: string[], errors: EventErrorContext[]) {
      @OnChange(orderFlow.pay)
      class Charge implements ChangeHandler<Order, Payment> {
        handle() {
          calls.push("machine");
        }
      }

      @OnChange(OrderStatusChanged)
      class Audit implements ChangeHandler<Order> {
        handle() {
          calls.push("tracker");
        }
      }

      @OnError(IllegalTransition)
      class Reject {
        handle(context: EventErrorContext) {
          errors.push(context);
        }
      }

      @On("app:run")
      class Run {
        *handle() {
          const tracker = yield* serviceKey(ChangeTrackerService, this);
          const flow = yield* serviceKey(orderFlow, this);
          const order = tracker.track(new Order("o1", "draft", 10));
          yield* flow.transition("submit", order);
          yield* flow.transition("pay", order, { amount: 1 });
          // The copy went draft, pending, paid: a path the commands lead along.
          yield* tracker.notifyEffect([order], undefined);
          calls.push("--");
          const revived = tracker.track(new Order("o2", "cancelled", 10));
          revived.status = "paid";
          const exit = yield* Effect.exit(tracker.notifyEffect([revived], undefined));
          calls.push(`exit:${received(exit) instanceof IllegalTransition}`);
        }
      }

      serviceFacts(Run, ChangeTrackerService, orderFlow);

      const options: UseStateMachineOptions = { handlers: [Charge], verify };
      const tracked: UseChangeTrackerOptions = { handlers: [Audit], errorHandlers: [Reject] };

      @Module()
      @UseEvents({ handlers: [Run] })
      @UseChangeTracker(tracked)
      @UseStateMachine(orderFlow, options)
      class Verified {
        onApplicationExecute(module: ModuleContext) {
          return module.get(EventBus).dispatchEffect("app:run");
        }
      }
      return Verified;
    }

    it("rejects, in the tracker's handlers, a state change no path of commands leads along", async () => {
      const calls: string[] = [];
      const errors: EventErrorContext[] = [];
      await booting(registration(true, calls, errors));
      expect(calls).toEqual(["machine", "tracker", "--", "exit:true"]);
      expect(errors.map((context) => [context.input, context.step])).toEqual([
        [
          expect.objectContaining({ _tag: "IllegalTransition", from: "cancelled", to: "paid" }),
          "change.handle",
        ],
      ]);
    });

    it("checks nothing without the option", async () => {
      const calls: string[] = [];
      const errors: EventErrorContext[] = [];
      await booting(registration(false, calls, errors));
      expect(calls).toEqual(["machine", "tracker", "--", "tracker", "exit:false"]);
      expect(errors).toEqual([]);
    });

    it("verifies each registered machine, as its own registration says", async () => {
      const errors: EventErrorContext[] = [];

      @OnChange(OrderStatusChanged)
      @OnChange(TicketStatusChanged)
      class Audit implements ChangeHandler<unknown> {
        handle() {}
      }

      @OnError(IllegalTransition)
      class Reject {
        handle(context: EventErrorContext) {
          errors.push(context);
        }
      }

      @On("app:run")
      class Run {
        *handle() {
          const tracker = yield* serviceKey(ChangeTrackerService, this);
          // A write past dispatch on each entity, along no path of its machine's commands.
          const order = tracker.track(new Order("o1", "cancelled"));
          const ticket = tracker.track(new Ticket("open"));
          order.status = "paid";
          ticket.status = "done";
          // A failure ends its notification, so each copy is notified on its own.
          yield* Effect.exit(tracker.notifyEffect([order], undefined));
          yield* Effect.exit(tracker.notifyEffect([ticket], undefined));
        }
      }

      serviceFacts(Run, ChangeTrackerService);

      @Module()
      @UseStateMachine(ticketFlow, { handlers: [], verify: false })
      @UseStateMachine(orderFlow, { handlers: [], verify: true })
      @UseEvents({ handlers: [Run] })
      @UseChangeTracker({ handlers: [Audit], errorHandlers: [Reject] })
      class OnlyOrders {
        onApplicationExecute(module: ModuleContext) {
          return module.get(EventBus).dispatchEffect("app:run");
        }
      }
      await booting(OnlyOrders);
      expect(errors.map((context) => context.input)).toEqual([
        expect.objectContaining({ _tag: "IllegalTransition", machine: "Order" }),
      ]);
      errors.length = 0;

      @Module()
      @UseStateMachine(ticketFlow, { handlers: [], verify: true })
      @UseStateMachine(orderFlow, { handlers: [], verify: true })
      @UseEvents({ handlers: [Run] })
      @UseChangeTracker({ handlers: [Audit], errorHandlers: [Reject] })
      class Both {
        onApplicationExecute(module: ModuleContext) {
          return module.get(EventBus).dispatchEffect("app:run");
        }
      }
      await booting(Both);
      expect(errors.map((context) => context.input)).toEqual([
        expect.objectContaining({ _tag: "IllegalTransition", machine: "Order" }),
        expect.objectContaining({ _tag: "IllegalTransition", machine: "Ticket" }),
      ]);
    });
  });

  describe("registration", () => {
    class Bare {
      handle() {}
    }

    it("rejects a handler that declares no event of the machine", () => {
      @OnChange(orderFlow.pay)
      class OfTheMachine implements ChangeHandler<Order> {
        handle() {}
      }
      @OnChange(ticketFlow.open)
      class OfAnother implements ChangeHandler<Ticket> {
        handle() {}
      }
      expect(() => UseStateMachine(orderFlow, { handlers: [Bare] })).toThrow(
        "Bare is registered with @UseStateMachine without @OnChange",
      );
      expect(() => UseStateMachine(orderFlow, { handlers: [OfTheMachine, OfAnother] })).toThrow(
        "OfAnother subscribes to an event the Order machine does not define",
      );
      expect(() => UseStateMachine(orderFlow, { handlers: [OfTheMachine] })).not.toThrow();
    });

    it("rejects a composite handler, which one transition can never satisfy", () => {
      @OnAllOf(orderFlow.submit, orderFlow.pay)
      class Both {
        handle() {}
      }
      expect(() => UseStateMachine(orderFlow, { handlers: [Both] })).toThrow(/@OnAllOf/);
    });

    it("rejects options it cannot read when it is decorated, and what is not a machine", () => {
      const generated = function* () {
        return { handlers: [] };
      };
      expect(() => UseStateMachine(orderFlow, generated as never)).toThrow(/plain options/);
      expect(() => UseStateMachine({} as never, { handlers: [] })).toThrow(TypeError);
      expect(() => UseStateMachine(orderFlow, { handlers: [() => true] } as never)).toThrow(
        TypeError,
      );
      expect(() => UseStateMachine(orderFlow, { handlers: [], verify: "yes" } as never)).toThrow(
        TypeError,
      );
    });
  });
});
