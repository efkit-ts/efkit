import type { ChangeContext, ChangeHandler, Tracked } from "@efkit/change-tracker";
import type { UseChangeTrackerOptions } from "@efkit/change-tracker";
import type { ModuleContext } from "@efkit/core/contracts";
import type { EventErrorContext } from "@efkit/events";
import type { UseStateMachineOptions } from "@efkit/state-machine";
import { createApplication } from "@efkit/app";
import { ChangeTrackerService, OnChange, OnAllOf, UseChangeTracker } from "@efkit/change-tracker";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventBus, On, OnError, UseEvents } from "@efkit/events";
import {
  defineStateMachine,
  IllegalTransition,
  ReentrantTransition,
  UseStateMachine,
} from "@efkit/state-machine";
import { Cause, Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";
import { orderFlow } from "./support/order-flow.js";
import { OrderStatusChanged } from "./support/order-status-changed.js";
import { Order } from "./support/order.js";
import { serviceFacts } from "./support/service-facts.js";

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
    @UseStateMachine({ machines: [orderFlow], handlers: [Charge, Receipt, Queue] })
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
    @UseStateMachine({ machines: [orderFlow], handlers: [Charge] })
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
    @UseStateMachine({ machines: [orderFlow], handlers: [Failing], errorHandlers: [Report] })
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
    @UseStateMachine({ machines: [orderFlow], handlers: [Again] })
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

      const options: UseStateMachineOptions = { machines: [orderFlow], handlers: [Charge], verify };
      const tracked: UseChangeTrackerOptions = { handlers: [Audit], errorHandlers: [Reject] };

      @Module()
      @UseEvents({ handlers: [Run] })
      @UseChangeTracker(tracked)
      @UseStateMachine(options)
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
  });

  describe("registration", () => {
    class Bare {
      handle() {}
    }

    it("rejects a handler that declares no event of the machines", () => {
      class Ticket {
        constructor(public status = "draft") {}
      }
      const ticketFlow = defineStateMachine(Ticket, "/status", {
        open: { from: "draft", to: "open" },
      });
      @OnChange(orderFlow.pay)
      class OfTheMachine implements ChangeHandler<Order> {
        handle() {}
      }
      @OnChange(ticketFlow.open)
      class OfAnother implements ChangeHandler<Ticket> {
        handle() {}
      }
      const machines = [orderFlow];
      expect(() => UseStateMachine({ machines, handlers: [Bare] })).toThrow(
        "Bare is registered with @UseStateMachine without @OnChange",
      );
      expect(() => UseStateMachine({ machines, handlers: [OfTheMachine, OfAnother] })).toThrow(
        "OfAnother subscribes to an event no machine of this registration defines",
      );
      expect(() => UseStateMachine({ machines, handlers: [OfTheMachine] })).not.toThrow();
    });

    it("rejects a composite handler, which one transition can never satisfy", () => {
      @OnAllOf(orderFlow.submit, orderFlow.pay)
      class Both {
        handle() {}
      }
      expect(() => UseStateMachine({ machines: [orderFlow], handlers: [Both] })).toThrow(
        /@OnAllOf/,
      );
    });

    it("rejects options it cannot read when it is decorated", () => {
      const generated = function* () {
        return { machines: [orderFlow], handlers: [] };
      };
      expect(() => UseStateMachine(generated as never)).toThrow(/plain options/);
      expect(() => UseStateMachine({ machines: [{}], handlers: [] } as never)).toThrow(TypeError);
      expect(() =>
        UseStateMachine({ machines: [orderFlow], handlers: [() => true] } as never),
      ).toThrow(TypeError);
      expect(() =>
        UseStateMachine({ machines: [orderFlow], handlers: [], verify: "yes" } as never),
      ).toThrow(TypeError);
    });
  });
});
