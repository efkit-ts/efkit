import type { ModuleContext } from "@efkit/core";
import type { EventContext } from "@efkit/events";
import { createApplication } from "@efkit/app";
import { DIContainer, invoke, Module, OperationScope, serviceKey, UseModule } from "@efkit/core";
import { EventBus, On, UseMiddleware } from "@efkit/events";
import { UseFeatureFlags } from "@efkit/feature";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { StandIn } from "./support/adapter.js";
import { application } from "./support/application.js";
import { Authenticate } from "./support/authenticate.js";
import { AuthenticatedQuote } from "./support/authenticated-quote.js";
import { CheckoutLifecycle } from "./support/checkout-lifecycle.js";
import { CheckoutService } from "./support/checkout-service.js";
import { PaymentModule } from "./support/payment-module.js";
import { Quote } from "./support/quote.js";
import { serviceFacts } from "./support/service-facts.js";

/** Boots `Root` to completion. */
const boot = (Root: new () => unknown): Promise<void> => Effect.runPromise(createApplication(Root));

/** Boots `Root` and lets it fail, as a mistake in its declarations should. */
const booting = (Root: new () => unknown): Promise<void> =>
  Effect.runPromise(createApplication(Root));

describe("the subject of a decision", () => {
  it("gives the adapter the attributes of the event", async () => {
    const adapter = new StandIn("pilot");
    await boot(
      application(adapter, [Quote], async (module) => {
        await module.get(EventBus).dispatch("checkout:quote", { correlationId: "chain-7" });
      }),
    );
    const [evaluation] = adapter.evaluations;
    expect(evaluation?.key).toBe("checkout.experiment");
    expect(evaluation?.subject).toEqual({
      id: expect.any(String),
      source: "EventModule",
      subject: "checkout:quote",
      correlationid: "chain-7",
      time: expect.any(String),
      type: "com.efkit.checkout.quote",
    });
  });

  it("gives the adapter the actor the authenticating stage stored", async () => {
    const adapter = new StandIn("pilot");
    await boot(
      application(
        adapter,
        [AuthenticatedQuote],
        async (module) => {
          await module.get(EventBus).dispatch("checkout:quote");
        },
        CheckoutLifecycle,
      ),
    );
    expect(adapter.evaluations[0]?.subject).toMatchObject({
      actor: { id: "user-1", displayname: "Ada" },
      subject: "checkout:quote",
    });
  });

  it("resolves a child dispatch with the subject of the chain it belongs to", async () => {
    const ids: string[] = [];
    @On("checkout:parent")
    @UseMiddleware(Authenticate)
    class Parent {
      async *handle(context: EventContext) {
        ids.push(context.event.id);
        // A handler reads the bus it is registered on at dispatch time, not as a dependency.
        const bus = yield* (yield* serviceKey(DIContainer, this)).resolve(EventBus);
        yield* bus.dispatchEffect("checkout:child");
      }
    }
    serviceFacts(Parent, DIContainer);
    @On("checkout:child")
    class Child {
      *handle(context: EventContext) {
        ids.push(context.event.id);
        const service = yield* serviceKey(CheckoutService, this);
        return yield* service.quote();
      }
    }
    serviceFacts(Child, CheckoutService);
    const adapter = new StandIn("pilot");
    await boot(
      application(
        adapter,
        [Parent, Child],
        async (module) => {
          await module.get(EventBus).dispatch("checkout:parent");
        },
        CheckoutLifecycle,
      ),
    );
    const [parent, child] = ids as [string, string];
    expect(adapter.evaluations).toHaveLength(1);
    expect(adapter.evaluations[0]?.subject).toMatchObject({
      actor: { id: "user-1", displayname: "Ada" },
      id: child,
      subject: "checkout:child",
      causationid: parent,
      correlationid: parent,
    });
  });

  it("resolves a chain with the subject of the event that started it", async () => {
    @On("checkout:parent")
    @UseMiddleware(Authenticate)
    class Parent {
      async *handle() {
        const service = yield* serviceKey(CheckoutService, this);
        const bus = yield* (yield* serviceKey(DIContainer, this)).resolve(EventBus);
        return [yield* service.quote(), yield* bus.dispatchEffect("checkout:child")];
      }
    }
    serviceFacts(Parent, CheckoutService, DIContainer);
    @On("checkout:child")
    class Child {
      *handle() {
        const service = yield* serviceKey(CheckoutService, this);
        return yield* service.quote();
      }
    }
    serviceFacts(Child, CheckoutService);
    const adapter = new StandIn("pilot");
    await boot(
      application(
        adapter,
        [Parent, Child],
        async (module) => {
          expect(await module.get(EventBus).dispatch("checkout:parent")).toEqual([
            "pilot",
            "pilot",
          ]);
        },
        CheckoutLifecycle,
      ),
    );
    expect(adapter.evaluations).toHaveLength(1);
    expect(adapter.evaluations[0]?.subject).toMatchObject({ subject: "checkout:parent" });
  });

  it("reads it outside an event under OperationScope.run", async () => {
    const adapter = new StandIn("pilot");
    @Module()
    @UseFeatureFlags({ adapter })
    @UseModule(PaymentModule)
    class Root {
      async onStartupStart(module: ModuleContext) {
        const scope = module.get(OperationScope);
        const quote = await Effect.runPromise(
          scope.run(invoke(() => module.get(CheckoutService).quote())),
        );
        expect(quote).toBe("pilot");
      }
    }
    await boot(Root);
    expect(adapter.evaluations).toEqual([{ key: "checkout.experiment", subject: {} }]);
  });

  it.each(["onStartupStart", "onStartupReady"] as const)(
    "cannot be read in the %s hook",
    async (hook) => {
      @Module()
      @UseFeatureFlags({ adapter: new StandIn(true) })
      @UseModule(PaymentModule)
      class Root {
        [hook](module: ModuleContext) {
          return invoke(() => module.get(CheckoutService).quote());
        }
      }
      await expect(booting(Root)).rejects.toThrow(
        "has request lifetime and needs an active operation",
      );
    },
  );

  it("cannot be read where no operation runs", async () => {
    @Module()
    @UseFeatureFlags({ adapter: new StandIn(true) })
    @UseModule(PaymentModule)
    class Root {
      onStartupStart(module: ModuleContext) {
        return invoke(() => module.get(CheckoutService).quote());
      }
    }
    await expect(booting(Root)).rejects.toThrow(
      "has request lifetime and needs an active operation",
    );
  });
});
