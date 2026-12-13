import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { EventBus, On, UseEvents } from "@efkit/events";
import { Feature, featureKey, UseFeatureFlags, UseFeatures } from "@efkit/feature";
import { Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";
import { StandIn } from "./support/adapter.js";
import { application } from "./support/application.js";
import { CheckoutV1 } from "./support/checkout-v1.js";
import { CheckoutV2 } from "./support/checkout-v2.js";
import { DoubleCheckoutService } from "./support/double-checkout.js";
import { PilotCheckout } from "./support/pilot-checkout.js";
import { QuoteTwice } from "./support/quote-twice.js";
import { Quote } from "./support/quote.js";
import { serviceFacts } from "./support/service-facts.js";

/** Boots `Root` to completion. */
const boot = (Root: new () => unknown): Promise<void> => Effect.runPromise(createApplication(Root));

/** The name of each branch `Quote` resolved to, once per answer. */
async function branchesWith(adapter: StandIn, answers: readonly unknown[]): Promise<string[]> {
  const names: string[] = [];
  const Root = application(adapter, [Quote], async (module) => {
    for (const answer of answers) {
      adapter.answer = answer;
      names.push(
        ((await module.get(EventBus).dispatch("checkout:quote")) as { branch: string }).branch,
      );
    }
  });
  await boot(Root);
  return names;
}

beforeEach(() => {
  CheckoutV1.built = 0;
  CheckoutV2.built = 0;
  PilotCheckout.built = 0;
});

describe("Feature", () => {
  it("resolves a feature with featureKey, which is serviceKey", () => {
    expect(featureKey).toBe(serviceKey);
  });

  it("resolves a token branch to the provider behind the token", async () => {
    const Pilot = createToken<PilotCheckout>("pilot-checkout");
    const TokenBranch = Feature.variant("checkout.token", {
      variants: { pilot: Pilot, control: CheckoutV1 },
      default: "control",
    });
    class TokenService {
      *read() {
        return yield* featureKey(TokenBranch, this);
      }
    }
    serviceFacts(TokenService, TokenBranch);
    @On("checkout:token")
    class Read {
      *handle() {
        const service = yield* serviceKey(TokenService, this);
        return yield* service.read();
      }
    }
    serviceFacts(Read, TokenService);
    @Module()
    @UseLayer(CheckoutV1)
    @UseLayer({
      token: Pilot,
      *use() {
        return new PilotCheckout();
      },
    })
    @UseLayer(TokenService)
    @UseFeatures({ features: [TokenBranch] })
    class Tokens {}
    const adapter = new StandIn("pilot");
    @Module()
    @UseFeatureFlags({ adapter })
    @UseModule(Tokens)
    @UseEvents({ handlers: [Read] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        const first = await bus.dispatch("checkout:token");
        const second = await bus.dispatch("checkout:token");
        // One provider serves the token and the branch: both operations see its one instance.
        expect(first).toBe(module.get(Pilot));
        expect(second).toBe(first);
        expect(first).toBeInstanceOf(PilotCheckout);
      }
    }
    await boot(Root);
  });

  it("selects the branch each form declares and builds every branch once", async () => {
    const adapter = new StandIn("redesigned");
    const Root = application(adapter, [Quote], async (module) => {
      const bus = module.get(EventBus);
      const read = async (answer: string) => {
        adapter.answer = answer;
        return (await bus.dispatch("checkout:quote")) as CheckoutV1 | CheckoutV2 | PilotCheckout;
      };
      const control = await read("control");
      const pilot = await read("pilot");
      const redesigned = await read("redesigned");
      // Two operations that select one branch resolve its one instance.
      expect([await read("control"), await read("pilot"), await read("redesigned")]).toEqual([
        control,
        pilot,
        redesigned,
      ]);
      expect(await read("pilot")).toBe(pilot);
      expect([control.branch, pilot.branch, redesigned.branch]).toEqual([
        "control",
        "pilot",
        "redesigned",
      ]);
    });
    await boot(Root);
    expect([CheckoutV1.built, CheckoutV2.built, PilotCheckout.built]).toEqual([1, 1, 1]);
  });

  it("evaluates once per operation and once per dispatched event", async () => {
    const adapter = new StandIn("pilot");
    const Root = application(adapter, [QuoteTwice], async function* (module) {
      const bus = module.get(EventBus);
      // The execute hook is one operation: both reads share one evaluation, without an event.
      expect(yield* module.get(DoubleCheckoutService).twice()).toEqual(["pilot", "pilot"]);
      expect(adapter.evaluations).toHaveLength(1);
      expect(adapter.evaluations[0]?.subject).toEqual({});
      // Each dispatched event is an operation of its own.
      expect(await bus.dispatch("checkout:twice")).toEqual(["pilot", "pilot"]);
      expect(await bus.dispatch("checkout:twice")).toEqual(["pilot", "pilot"]);
      expect(adapter.evaluations).toHaveLength(3);
    });
    await boot(Root);
  });

  it.each([
    [
      "a thrown error",
      (): unknown => {
        throw new Error("flag service down");
      },
    ],
    ["a rejected Promise", (): unknown => Promise.reject(new Error("flag service down"))],
    ["a failed Effect", (): unknown => Effect.fail("flag service down")],
    ["a defect", (): unknown => Effect.die("flag service down")],
    [
      "a generator that throws",
      function* (): Generator {
        throw new Error("flag service down");
      },
    ],
  ])("selects the default on %s", async (_name, answer) => {
    expect(await branchesWith(new StandIn(answer), ["ignored"])).toEqual(["control"]);
    expect(CheckoutV1.built).toBe(1);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["an object", { branch: "pilot" }],
    ["a name no branch declares", "unknown"],
  ])("selects the default on %s", async (_name, answer) => {
    expect(await branchesWith(new StandIn(answer), ["ignored"])).toEqual(["control"]);
  });

  it("names a branch by a string, a number or a boolean", async () => {
    class OnBranch {}
    class OffBranch {}
    class Single {}
    const Toggle = Feature.variant("toggle", {
      variants: { true: OnBranch, false: OffBranch, "1": Single },
      default: "false",
    });
    class ToggleService {
      *read() {
        return (yield* featureKey(Toggle, this)).constructor.name;
      }
    }
    serviceFacts(ToggleService, Toggle);
    @On("toggle:read")
    class Read {
      *handle() {
        const service = yield* serviceKey(ToggleService, this);
        return yield* service.read();
      }
    }
    serviceFacts(Read, ToggleService);
    @Module()
    @UseLayer(OnBranch)
    @UseLayer(OffBranch)
    @UseLayer(Single)
    @UseLayer(ToggleService)
    @UseFeatures({ features: [Toggle] })
    class Toggles {}
    const adapter = new StandIn(true);
    @Module()
    @UseFeatureFlags({ adapter })
    @UseModule(Toggles)
    @UseEvents({ handlers: [Read] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const names: string[] = [];
        for (const answer of [true, "TRUE", false, 1, "1", 0, 2, "on"]) {
          adapter.answer = answer;
          names.push((await module.get(EventBus).dispatch("toggle:read")) as string);
        }
        expect(names).toEqual([
          "OnBranch",
          "OffBranch",
          "OffBranch",
          "Single",
          "Single",
          "OffBranch",
          "OffBranch",
          "OffBranch",
        ]);
      }
    }
    await boot(Root);
  });

  it("selects on only when the adapter evaluates true", async () => {
    class FastRefunds {
      readonly kind = "fast";
    }
    class SlowRefunds {
      readonly kind = "slow";
    }
    const FastRefundsFlag = Feature.enable("payments.fast-refunds", FastRefunds, SlowRefunds);
    class RefundService {
      *refund() {
        const refunds = yield* featureKey(FastRefundsFlag, this);
        return refunds.kind;
      }
    }
    serviceFacts(RefundService, FastRefundsFlag);
    @On("payments:refund")
    class Refund {
      *handle() {
        const service = yield* serviceKey(RefundService, this);
        return yield* service.refund();
      }
    }
    serviceFacts(Refund, RefundService);
    @Module()
    @UseLayer(FastRefunds)
    @UseLayer(SlowRefunds)
    @UseLayer(RefundService)
    @UseFeatures({ features: [FastRefundsFlag] })
    class Refunds {}
    const adapter = new StandIn(true);
    @Module()
    @UseFeatureFlags({ adapter })
    @UseModule(Refunds)
    @UseEvents({ handlers: [Refund] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const kinds: string[] = [];
        for (const answer of [true, "true", false, undefined, "yes"]) {
          adapter.answer = answer;
          kinds.push((await module.get(EventBus).dispatch("payments:refund")) as string);
        }
        expect(kinds).toEqual(["fast", "fast", "slow", "slow", "slow"]);
      }
    }
    await boot(Root);
  });
});
