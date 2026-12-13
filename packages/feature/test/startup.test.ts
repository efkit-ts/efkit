import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { EventBus, On, UseEvents } from "@efkit/events";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import {
  Feature,
  FeatureFlagAdapter,
  FeatureFlagsModule,
  UseFeatureFlags,
  UseFeatures,
} from "../src/index.js";
import { StandIn } from "./support/adapter.js";
import { CheckoutService } from "./support/checkout-service.js";
import { CheckoutV1 } from "./support/checkout-v1.js";
import { CheckoutV2 } from "./support/checkout-v2.js";
import { Checkout } from "./support/checkout.js";
import { serviceFacts } from "./support/service-facts.js";

/** Boots `Root` and lets it fail, as a mistake in its declarations should. */
const booting = (Root: new () => unknown): Promise<void> =>
  Effect.runPromise(createApplication(Root));

/** Reads the feature and returns the branch it resolved to. */
@On("checkout:quote")
class Quote {
  *handle() {
    const service = yield* serviceKey(CheckoutService, this);
    return yield* service.checkout();
  }
}
serviceFacts(Quote, CheckoutService);

@Module()
@UseLayer(CheckoutV1)
@UseLayer(CheckoutV2)
@UseLayer(CheckoutService)
@UseFeatures({ features: [Checkout] })
class PaymentModule {}

class Settings {
  constructor(readonly answer: unknown) {}
}

/**
 * An application that declares `options` behind `UseFeatureFlags`, provides `Settings` on the
 * declaring module, and reads the feature once.
 */
function withOptions(options: unknown, read?: (checkout: unknown) => void): new () => unknown {
  @Module()
  @UseLayer(Settings, new Settings("pilot"))
  @UseModule(PaymentModule)
  @UseFeatureFlags(options as never)
  @UseEvents({ handlers: [Quote] })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return module
        .get(EventBus)
        .dispatchEffect("checkout:quote")
        .pipe(Effect.tap((checkout) => Effect.sync(() => read?.(checkout))));
    }
  }
  return Root;
}

describe("UseFeatureFlags", () => {
  it("fails startup when the application registers no adapter", async () => {
    @Module()
    @UseModule(PaymentModule)
    @UseEvents({ handlers: [Quote] })
    class Root {}
    await expect(booting(Root)).rejects.toThrow("Missing provider: FeatureFlagAdapter");
  });

  it("admits one registration: a second fails startup", async () => {
    @Module()
    @UseFeatureFlags({ adapter: new StandIn() })
    class Billing {}
    @Module()
    @UseFeatureFlags({ adapter: new StandIn() })
    @UseModule(Billing)
    @UseModule(PaymentModule)
    class Root {}
    await expect(booting(Root)).rejects.toThrow("Feature flags are configured more than once");
  });

  it("requires an adapter when the module is imported without UseFeatureFlags", async () => {
    @Module()
    @UseModule(FeatureFlagsModule)
    class Root {}
    await expect(booting(Root)).rejects.toThrow("UseFeatureFlags requires an adapter");
  });

  it("reads a generator's options in the declaring module's scope", async () => {
    let adapter: StandIn | undefined;
    const answers: unknown[] = [];
    const Root = withOptions(
      function* () {
        const settings = yield* serviceKey(Settings);
        adapter = new StandIn(settings.answer);
        return { adapter };
      },
      (checkout) => answers.push((checkout as { branch: string }).branch),
    );
    await Effect.runPromise(createApplication(Root));
    expect(answers).toEqual(["pilot"]);
    expect(adapter?.evaluations).toHaveLength(1);
  });

  it("builds a definition in the declaring module's scope, binds its adapter and disposes it", async () => {
    const token = createToken<FeatureFlagAdapter>("test/adapter");
    let disposed = 0;
    const answers: unknown[] = [];
    const Root = withOptions(
      {
        adapter: {
          token,
          provider: {
            token,
            *use() {
              // The provider reads a provider of the module that declared the options.
              const settings = yield* serviceKey(Settings);
              return new StandIn(settings.answer);
            },
            dispose: () => {
              disposed++;
            },
          },
        },
      },
      (checkout) => answers.push((checkout as { branch: string }).branch),
    );
    await Effect.runPromise(createApplication(Root));
    expect(answers).toEqual(["pilot"]);
    expect(disposed).toBe(1);
  });

  it("checks the adapter a generator resolves when the application starts", async () => {
    const Root = withOptions(function* () {
      return { adapter: null };
    });
    const failure = await booting(Root).then(
      () => undefined,
      (error: unknown) => error as Error,
    );
    expect(failure?.message).toBe(
      "Root failed resolving configuration factory for FeatureFlagsModule",
    );
    expect(failure?.cause).toBeInstanceOf(TypeError);
    expect(String(failure?.cause)).toContain("UseFeatureFlags requires an adapter");
  });
});

describe("UseFeatures", () => {
  it("fails startup when two modules register one feature", async () => {
    @Module()
    @UseFeatures({ features: [Checkout] })
    class Another {}
    @Module()
    @UseFeatureFlags({ adapter: new StandIn() })
    @UseModule(PaymentModule)
    @UseModule(Another)
    class Root {}
    await expect(booting(Root)).rejects.toThrow("Duplicate provider");
  });

  it("fails startup when a module lists one feature twice", async () => {
    @Module()
    @UseFeatures({ features: [Checkout, Checkout] })
    class Twice {}
    @Module()
    @UseFeatureFlags({ adapter: new StandIn() })
    @UseModule(Twice)
    class Root {}
    await expect(booting(Root)).rejects.toThrow("Duplicate provider");
  });

  it("fails startup when a branch that is never selected fails to build", async () => {
    const Flaky = Feature.variant("checkout.flaky", {
      variants: {
        control: CheckoutV1,
        broken: function* () {
          throw new Error("branch factory failed");
        },
      },
      default: "control",
    });
    @Module()
    @UseLayer(CheckoutV1)
    @UseFeatures({ features: [Flaky] })
    class Flags {}
    @Module()
    @UseFeatureFlags({ adapter: new StandIn("control") })
    @UseModule(Flags)
    class Root {}
    await expect(booting(Root)).rejects.toThrow("branch factory failed");
  });

  it("fails startup when a token branch names a request provider", async () => {
    class PerRequest {}
    const Request = createToken<PerRequest>("test/request");
    const PerEvent = Feature.variant("checkout.request", {
      variants: { control: Request, pilot: Effect.succeed(new PerRequest()) },
      default: "control",
    });
    @Module()
    @UseLayer({
      token: Request,
      lifetime: "request",
      *use() {
        return new PerRequest();
      },
    })
    @UseFeatures({ features: [PerEvent] })
    class Flags {}
    @Module()
    @UseFeatureFlags({ adapter: new StandIn() })
    @UseModule(Flags)
    class Root {}
    await expect(booting(Root)).rejects.toThrow("cannot inject request provider");
  });

  it("fails startup when a token branch names no provider", async () => {
    class Missing {}
    const Unwired = Feature.variant("checkout.unwired", {
      variants: { control: Missing },
      default: "control",
    });
    @Module()
    @UseFeatures({ features: [Unwired] })
    class Flags {}
    @Module()
    @UseFeatureFlags({ adapter: new StandIn() })
    @UseModule(Flags)
    class Root {}
    await expect(booting(Root)).rejects.toThrow("Missing provider: Missing");
  });
});

describe("declarations", () => {
  class On {}
  const variant = Feature.variant as (...args: unknown[]) => unknown;

  it("creates a token named by the key", () => {
    expect(String(Checkout)).toBe("Symbol(checkout.experiment)");
  });

  it.each([
    ["an empty key", ["", { variants: { on: On }, default: "on" }]],
    ["a key that is not a string", [42, { variants: { on: On }, default: "on" }]],
    ["no options", ["flag", undefined]],
    ["variants that are not an object", ["flag", { default: "on" }]],
    ["no variants", ["flag", { variants: {}, default: "on" }]],
    ["an empty branch name", ["flag", { variants: { "": On }, default: "" }]],
    [
      "a branch that is neither a token, a generator nor an Effect",
      ["flag", { variants: { on: "yes" }, default: "on" }],
    ],
    ["a default that names no branch", ["flag", { variants: { on: On }, default: "off" }]],
  ])("rejects %s", (_name, args) => {
    expect(() => variant(...args)).toThrow(TypeError);
  });

  it("rejects statics that declare no features", () => {
    expect(() => UseFeatures(undefined as never)).toThrow(
      "UseFeatures requires an array of features",
    );
    expect(() => UseFeatures({} as never)).toThrow("UseFeatures requires an array of features");
    expect(() => UseFeatures({ features: "Checkout" } as never)).toThrow(
      "UseFeatures requires an array of features",
    );
    expect(() => UseFeatures({ features: [Symbol("nope")] })).toThrow(
      "Symbol(nope) is not a feature: declare it with Feature.enable or Feature.variant",
    );
  });

  it("rejects options that declare no adapter", () => {
    expect(() => UseFeatureFlags()).toThrow("UseFeatureFlags requires options");
    for (const options of [{}, { adapter: null }, { adapter: { token: Symbol("x") } }]) {
      expect(() => UseFeatureFlags(options as never)).toThrow(
        "UseFeatureFlags requires an adapter",
      );
    }
  });
});
