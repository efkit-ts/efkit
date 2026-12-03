import { bootstrap } from "@effex/app/host";
import { Module, ModuleInfo, UseLayer, UseModule, serviceKey } from "@effex/core";
import { describe, expect, it } from "vitest";
import type { EventErrorContext, EventLifecycle } from "../src/index.js";
import { serviceFacts } from "../../core/test/support/service-facts.js";
import {
  EventBus,
  EventModule,
  Middleware,
  On,
  OnError,
  OnStage,
  UseMiddleware,
} from "../src/index.js";

const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;

class OrdersCounter {
  readonly owner = "orders";
}

class BillingCounter {
  readonly owner = "billing";
}

class OrderFailure extends Error {}

class GatewayService {
  send(id: string): string {
    return `sent ${id}`;
  }
}

/** Instances seen on the order and accounting paths: payment, gateway, payment, gateway. */
const seen: unknown[] = [];

class PaymentService {
  *charge(id: string) {
    const gateway = yield* serviceKey(GatewayService, this);
    seen.push(gateway);
    return gateway.send(id);
  }
}
serviceFacts(PaymentService, GatewayService);

class OrderService {
  *place(id: string) {
    const payment = yield* serviceKey(PaymentService, this);
    seen.push(payment);
    return yield* payment.charge(id);
  }
}
serviceFacts(OrderService, PaymentService);

class RefundService {
  *refund(id: string) {
    const payment = yield* serviceKey(PaymentService, this);
    seen.push(payment);
    return yield* payment.charge(`refund ${id}`);
  }
}
serviceFacts(RefundService, PaymentService);

describe("class services in event capabilities", () => {
  it("lets a handler, its middleware and an error handler read their own module's services", async () => {
    const events: string[] = [];
    const reports: string[] = [];
    let fail = false;
    @Middleware()
    class Tag {
      @OnStage(Lifecycle, "guard")
      *before() {
        const counter = yield* serviceKey(OrdersCounter, this);
        events.push(`middleware:${counter.owner}`);
      }
    }
    serviceFacts(Tag, OrdersCounter);
    @On("order.place")
    @UseMiddleware(Tag)
    class PlaceOrder {
      *handle() {
        const counter = yield* serviceKey(OrdersCounter, this);
        const info = yield* serviceKey(ModuleInfo, this);
        events.push(`handler:${counter.owner}:${info.module?.name}`);
        if (fail) {
          throw new OrderFailure("failed");
        }
        return counter.owner;
      }
    }
    serviceFacts(PlaceOrder, OrdersCounter, ModuleInfo);
    @OnError(OrderFailure)
    class Report {
      *handle(_context: EventErrorContext) {
        const counter = yield* serviceKey(OrdersCounter, this);
        reports.push(counter.owner);
      }
    }
    serviceFacts(Report, OrdersCounter);
    @On("invoice.create")
    class CreateInvoice {
      *handle() {
        const counter = yield* serviceKey(BillingCounter, this);
        return counter.owner;
      }
    }
    serviceFacts(CreateInvoice, BillingCounter);
    @Module()
    @UseLayer(OrdersCounter)
    @UseModule(
      EventModule.configure(() => ({
        handlers: [PlaceOrder],
        lifecycle: Lifecycle,
        errorHandlers: [Report],
      })),
    )
    class Orders {}
    @Module()
    @UseLayer(BillingCounter)
    @UseModule(EventModule.configure(() => ({ handlers: [CreateInvoice] })))
    class Billing {}
    @Module()
    @UseModule(Orders)
    @UseModule(Billing)
    class Root {}
    const app = await bootstrap(Root);
    try {
      const bus = app.get(EventBus);
      // A sibling module and the host both dispatch: the handler's owner decides.
      expect(await bus.dispatch("order.place", { module: Billing })).toBe("orders");
      expect(await bus.dispatch("order.place")).toBe("orders");
      expect(await bus.dispatch("invoice.create", { module: Orders })).toBe("billing");
      expect(events).toEqual([
        "middleware:orders",
        "handler:orders:Orders",
        "middleware:orders",
        "handler:orders:Orders",
      ]);
      fail = true;
      await expect(bus.dispatch("order.place", { module: Root })).rejects.toBeInstanceOf(
        OrderFailure,
      );
      expect(reports).toEqual(["orders"]);
    } finally {
      await app.shutdown();
    }
  });

  it("shares one PaymentService and GatewayService between the order and accounting paths", async () => {
    seen.length = 0;
    @On("order.place")
    class PlaceOrder {
      *handle() {
        const orders = yield* serviceKey(OrderService, this);
        return yield* orders.place("42");
      }
    }
    serviceFacts(PlaceOrder, OrderService);
    @On("order.refund")
    class RefundOrder {
      *handle() {
        const refunds = yield* serviceKey(RefundService, this);
        return yield* refunds.refund("7");
      }
    }
    serviceFacts(RefundOrder, RefundService);
    @Module()
    @UseLayer(GatewayService)
    class GatewayModule {}
    @Module()
    @UseModule(GatewayModule)
    @UseLayer(PaymentService)
    class PaymentModule {}
    @Module()
    @UseModule(PaymentModule)
    @UseLayer(OrderService)
    @UseModule(EventModule.configure(() => ({ handlers: [PlaceOrder] })))
    class OrderModule {}
    @Module()
    @UseModule(PaymentModule)
    @UseLayer(RefundService)
    class RefundModule {}
    @Module()
    @UseModule(RefundModule)
    @UseModule(EventModule.configure(() => ({ handlers: [RefundOrder] })))
    class AccountingModule {}
    @Module()
    @UseModule(OrderModule)
    @UseModule(AccountingModule)
    class Root {}
    const app = await bootstrap(Root);
    try {
      const bus = app.get(EventBus);
      expect(await bus.dispatch("order.place")).toBe("sent 42");
      expect(await bus.dispatch("order.refund")).toBe("sent refund 7");
      expect(seen[0]).toBeInstanceOf(PaymentService);
      expect(seen[1]).toBeInstanceOf(GatewayService);
      expect(seen[2]).toBe(seen[0]);
      expect(seen[3]).toBe(seen[1]);
      expect(seen[0]).toBe(app.get(PaymentService));
      expect(seen[1]).toBe(app.get(GatewayService));
    } finally {
      await app.shutdown();
    }
  });

  it("rejects a handler with a missing dependency before any handler runs", async () => {
    let calls = 0;
    @On("order.place")
    class Broken {
      *handle() {
        calls++;
        const gateway = yield* serviceKey(GatewayService, this);
        return gateway.send("1");
      }
    }
    serviceFacts(Broken, GatewayService);
    @Module()
    @UseModule(EventModule.configure(() => ({ handlers: [Broken] })))
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow("Missing provider: GatewayService");
    expect(calls).toBe(0);
  });

  it("reports a cycle when a handler reads the bus it is registered on", async () => {
    @On("order.place")
    class Selfish {
      *handle() {
        const bus = yield* serviceKey(EventBus, this);
        return bus.dispatch("order.place");
      }
    }
    serviceFacts(Selfish, EventBus);
    @Module()
    @UseModule(EventModule.configure(() => ({ handlers: [Selfish] })))
    class Root {}
    await expect(bootstrap(Root)).rejects.toThrow(
      "Provider cycle: EventBus -> Selfish -> EventBus",
    );
  });
});
