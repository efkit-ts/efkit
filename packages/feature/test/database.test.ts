import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import { Clock, type Duration, Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import type { DatabaseFeatureFlagsOptions, FeatureFlagRow } from "../src/index.js";
import { databaseFeatureFlags, UseFeatureFlags, UseFeatures } from "../src/index.js";
import { CheckoutService } from "./support/checkout-service.js";
import { CheckoutV1 } from "./support/checkout-v1.js";
import { CheckoutV2 } from "./support/checkout-v2.js";
import { Checkout } from "./support/checkout.js";
import { manualClock } from "./support/clock.js";
import { serviceFacts } from "./support/service-facts.js";

/** Answers `control` or `pilot`, the branch the flag's row names. */
@On("checkout:quote")
class Quote {
  *handle() {
    const service = yield* serviceKey(CheckoutService, this);
    return yield* service.quote();
  }
}
serviceFacts(Quote, CheckoutService);

@Module()
@UseLayer(CheckoutV1)
@UseLayer(CheckoutV2)
@UseLayer(CheckoutService)
@UseFeatures({ features: [Checkout] })
class CheckoutModule {}

/** The rows a test serves, and how many times the adapter read them. */
function table(initial: readonly FeatureFlagRow[]) {
  const state = {
    rows: initial as readonly FeatureFlagRow[],
    failure: undefined as Error | undefined,
    loads: 0,
  };
  const load: DatabaseFeatureFlagsOptions["load"] = () => {
    state.loads++;
    return state.failure ? Promise.reject(state.failure) : Promise.resolve(state.rows);
  };
  return { state, load };
}

/** An application whose database adapter is built from `options`, and that reads the flag. */
function application(
  options: DatabaseFeatureFlagsOptions,
  execute: (module: ModuleContext) => unknown,
) {
  @Module()
  @UseFeatureFlags({ adapter: databaseFeatureFlags(options) })
  @UseModule(CheckoutModule)
  @UseEvents({ handlers: [Quote] })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module);
    }
  }
  return Root;
}

/** Boots `Root` with a clock the test sets by hand. */
const boot = (Root: new () => unknown, clock = manualClock()) =>
  Effect.runPromise(Effect.provideService(createApplication(Root), Clock.Clock, clock.clock));

const disabled = { key: "checkout.experiment", value: "control" };
const enabled = { key: "checkout.experiment", value: "pilot" };

describe("databaseFeatureFlags", () => {
  it.each([
    ["a value", (): unknown => [enabled]],
    ["a Promise", (): unknown => Promise.resolve([enabled])],
    ["an Effect", (): unknown => Effect.succeed([enabled])],
    [
      "a generator",
      function* (): Generator {
        return yield* Effect.succeed([enabled]);
      },
    ],
  ])("answers from rows loaded through %s", async (_name, load) => {
    const Root = application(
      { load: load as DatabaseFeatureFlagsOptions["load"] },
      async (module) => {
        expect(await module.get(EventBus).dispatch("checkout:quote")).toBe("pilot");
      },
    );
    await boot(Root);
  });

  it("reads the rows once at startup and answers from them without a query", async () => {
    const { state, load } = table([disabled]);
    const clock = manualClock();
    const Root = application({ load }, async (module) => {
      expect(state.loads).toBe(1);
      expect(await module.get(EventBus).dispatch("checkout:quote")).toBe("control");
      expect(await module.get(EventBus).dispatch("checkout:quote")).toBe("control");
      expect(state.loads).toBe(1);
    });
    await boot(Root, clock);
  });

  it("reads again in the background once refresh has elapsed, and keeps answering meanwhile", async () => {
    const { state, load } = table([disabled]);
    const clock = manualClock();
    const Root = application({ load, refresh: "30 seconds" }, async (module) => {
      const bus = module.get(EventBus);
      state.rows = [enabled];
      // Not yet stale: no read, and the answer is the one it has.
      clock.advance(29_000);
      expect(await bus.dispatch("checkout:quote")).toBe("control");
      expect(state.loads).toBe(1);
      // Stale: this evaluation starts a read and still answers from the rows it has.
      clock.advance(2_000);
      expect(await bus.dispatch("checkout:quote")).toBe("control");
      await vi.waitFor(() => expect(state.loads).toBe(2));
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      // The rows it just read are not stale: the interval starts again.
      state.rows = [disabled];
      clock.advance(29_000);
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      expect(state.loads).toBe(2);
      clock.advance(2_000);
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      await vi.waitFor(() => expect(state.loads).toBe(3));
      expect(await bus.dispatch("checkout:quote")).toBe("control");
    });
    await boot(Root, clock);
  });

  it("keeps its rows when a read fails, and waits another interval before it reads again", async () => {
    const { state, load } = table([enabled]);
    const clock = manualClock();
    const Root = application({ load, refresh: "1 second" }, async (module) => {
      const bus = module.get(EventBus);
      state.failure = new Error("database unavailable");
      clock.advance(1_000);
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      await vi.waitFor(() => expect(state.loads).toBe(2));
      // A failed read counts as a read: the interval starts again.
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      expect(state.loads).toBe(2);
      state.failure = undefined;
      state.rows = [disabled];
      clock.advance(1_000);
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      await vi.waitFor(() => expect(state.loads).toBe(3));
      expect(await bus.dispatch("checkout:quote")).toBe("control");
    });
    await boot(Root, clock);
  });

  it("reads once when no refresh is given", async () => {
    const { state, load } = table([disabled]);
    const clock = manualClock();
    const Root = application({ load }, async (module) => {
      clock.advance(24 * 60 * 60 * 1000);
      expect(await module.get(EventBus).dispatch("checkout:quote")).toBe("control");
      expect(state.loads).toBe(1);
    });
    await boot(Root, clock);
  });

  it("fails startup when the first read fails", async () => {
    const { state, load } = table([]);
    state.failure = new Error("database unavailable");
    const Root = application({ load }, () => undefined);
    await expect(boot(Root)).rejects.toThrow("database unavailable");
  });

  it.each([
    ["a row without a key", [{ value: true }]],
    ["a row with neither a boolean nor a branch name", [{ key: "checkout.experiment", value: 1 }]],
    ["a row that is not an object", ["checkout.experiment"]],
  ])("fails startup on %s", (_name, rows) => {
    const Root = application({ load: () => rows as never }, () => undefined);
    return expect(boot(Root)).rejects.toThrow(
      "A feature flag row is a key with a boolean or a branch name",
    );
  });

  it("rejects options that name no load or an invalid refresh", () => {
    expect(() => databaseFeatureFlags({} as never)).toThrow(
      "databaseFeatureFlags requires a load function",
    );
    for (const refresh of [-1, "soon", Number.NaN] as unknown as Duration.Input[]) {
      expect(() => databaseFeatureFlags({ load: () => [], refresh })).toThrow(
        "databaseFeatureFlags refresh must be a non-negative duration",
      );
    }
  });
});
