import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { LoggingService, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventBus, On, UseEvents } from "@efkit/events";
import { type Duration, Effect, Logger } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DatabaseFeatureFlagsOptions } from "../src/index.js";
import { databaseFeatureFlags, UseFeatureFlags, UseFeatures } from "../src/index.js";
import { CheckoutService } from "./support/checkout-service.js";
import { CheckoutV1 } from "./support/checkout-v1.js";
import { CheckoutV2 } from "./support/checkout-v2.js";
import { Checkout } from "./support/checkout.js";
import { manualTime } from "./support/clock.js";
import { serviceFacts } from "./support/service-facts.js";

const key = "checkout.experiment";
const control = { [key]: "control" };
const pilot = { [key]: "pilot" };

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

/** The flags a test serves through `read`, and how many times the adapter read them. */
function table(read?: () => unknown) {
  const state = {
    flags: control as Readonly<Record<string, boolean | string>>,
    failure: undefined as Error | undefined,
    loads: 0,
  };
  const load: DatabaseFeatureFlagsOptions["load"] = () => {
    state.loads++;
    if (read) {
      return read() as ReturnType<DatabaseFeatureFlagsOptions["load"]>;
    }
    return state.failure ? Promise.reject(state.failure) : Promise.resolve(state.flags);
  };
  return { state, load };
}

/** An application whose adapter is `databaseFeatureFlags(options)`, and that reads the flag. */
function application(
  options: DatabaseFeatureFlagsOptions,
  execute: (module: ModuleContext) => unknown,
  onStartup?: (module: ModuleContext) => void,
) {
  @Module()
  @UseFeatureFlags({ adapter: databaseFeatureFlags(options) })
  @UseModule(CheckoutModule)
  @UseEvents({ handlers: [Quote] })
  class Root {
    onStartupStart(module: ModuleContext) {
      onStartup?.(module);
    }

    onApplicationExecute(module: ModuleContext) {
      return execute(module);
    }
  }
  return Root;
}

const boot = (Root: new () => unknown) => Effect.runPromise(createApplication(Root));

afterEach(() => {
  vi.restoreAllMocks();
});

/** Waits until the adapter has read `count` times. */
const read = (state: { loads: number }, count: number) =>
  vi.waitFor(() => expect(state.loads).toBe(count));

describe("databaseFeatureFlags", () => {
  it.each([
    ["a value", (): unknown => ({ ...pilot })],
    ["a Promise", (): unknown => Promise.resolve({ ...pilot })],
    ["an Effect", (): unknown => Effect.succeed({ ...pilot })],
    [
      "a generator",
      function* (): Generator {
        return yield* Effect.succeed({ ...pilot });
      },
    ],
  ])("answers from flags loaded through %s", async (_name, through) => {
    const { state, load } = table(through);
    const Root = application({ load }, async (module) => {
      const bus = module.get(EventBus);
      // The first evaluation starts the read.
      await bus.dispatch("checkout:quote");
      await read(state, 1);
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
    });
    await boot(Root);
  });

  it("reads on the first evaluation, without waiting for it, then answers without a query", async () => {
    const { state, load } = table();
    state.flags = pilot;
    const Root = application({ load }, async (module) => {
      const bus = module.get(EventBus);
      expect(state.loads).toBe(0);
      // A read that has not answered yet leaves the default branch.
      expect(await bus.dispatch("checkout:quote")).toBe("control");
      await read(state, 1);
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      expect(state.loads).toBe(1);
    });
    await boot(Root);
  });

  it("reads again in the background once refresh has elapsed, and keeps answering meanwhile", async () => {
    const { state, load } = table();
    state.flags = pilot;
    const time = manualTime();
    const Root = application({ load, refresh: "30 seconds" }, async (module) => {
      const bus = module.get(EventBus);
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
      // Not yet stale: no read, and the answer is the one it holds.
      state.flags = control;
      time.advance(29_000);
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      expect(state.loads).toBe(1);
      // Stale: this evaluation starts a read and still answers from the flags it holds.
      time.advance(2_000);
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      await read(state, 2);
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("control"));
      // The flags it just read are not stale: the interval starts again.
      state.flags = pilot;
      time.advance(29_000);
      expect(await bus.dispatch("checkout:quote")).toBe("control");
      expect(state.loads).toBe(2);
      time.advance(2_000);
      expect(await bus.dispatch("checkout:quote")).toBe("control");
      await read(state, 3);
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
    });
    await boot(Root);
  });

  it("keeps its flags when a read fails, and waits another interval before it reads again", async () => {
    const records: string[] = [];
    const { state, load } = table();
    state.flags = pilot;
    const time = manualTime();
    const Root = application(
      { load, refresh: "1 second" },
      async (module) => {
        const bus = module.get(EventBus);
        await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
        state.failure = new Error("database unavailable");
        state.flags = control;
        time.advance(1_000);
        expect(await bus.dispatch("checkout:quote")).toBe("pilot");
        await read(state, 2);
        // A failed read counts as a read: the interval starts again, and the flags it holds stay.
        await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
        expect(state.loads).toBe(2);
        time.advance(999);
        expect(await bus.dispatch("checkout:quote")).toBe("pilot");
        expect(state.loads).toBe(2);
        state.failure = undefined;
        time.advance(1);
        expect(await bus.dispatch("checkout:quote")).toBe("pilot");
        await read(state, 3);
        await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("control"));
      },
      // What the application logs goes to the records, as the default logger is replaced.
      (module) => {
        module
          .get(LoggingService)
          .swapProvider(Logger.make(({ message }) => records.push(String(message))));
      },
    );
    await boot(Root);
    // Each failed read is reported; the one that recovered is not.
    expect(records.filter((message) => message === "Feature flags were not read")).toHaveLength(1);
  });

  it("keeps its flags when a read answers a flag that is not a boolean or a branch name", async () => {
    const { state, load } = table();
    state.flags = pilot;
    const time = manualTime();
    const Root = application({ load, refresh: "1 second" }, async (module) => {
      const bus = module.get(EventBus);
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
      state.flags = { [key]: 1 } as never;
      time.advance(1_000);
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      await read(state, 2);
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
    });
    await boot(Root);
  });

  it("tries a failed first read again on the next evaluation", async () => {
    const { state, load } = table();
    state.failure = new Error("database unavailable");
    state.flags = pilot;
    const Root = application({ load }, async (module) => {
      const bus = module.get(EventBus);
      expect(await bus.dispatch("checkout:quote")).toBe("control");
      // A failed first read holds no interval: the next evaluation reads again.
      await vi.waitFor(async () => {
        expect(await bus.dispatch("checkout:quote")).toBe("control");
        expect(state.loads).toBe(2);
      });
      state.failure = undefined;
      await vi.waitFor(async () => {
        expect(await bus.dispatch("checkout:quote")).toBe("control");
        expect(state.loads).toBe(3);
      });
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
      expect(state.loads).toBe(3);
    });
    await boot(Root);
  });

  it("reads once when no refresh is given", async () => {
    const { state, load } = table();
    state.flags = pilot;
    const time = manualTime();
    const Root = application({ load }, async (module) => {
      const bus = module.get(EventBus);
      await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
      time.advance(24 * 60 * 60 * 1000);
      expect(await bus.dispatch("checkout:quote")).toBe("pilot");
      expect(state.loads).toBe(1);
    });
    await boot(Root);
  });

  it("rejects options that name no load or an invalid refresh", () => {
    expect(() => databaseFeatureFlags({} as never)).toThrow(
      "databaseFeatureFlags requires a load function",
    );
    for (const refresh of [0, -1, "soon", Number.NaN] as unknown as Duration.Input[]) {
      expect(() => databaseFeatureFlags({ load: () => ({}), refresh })).toThrow(
        "databaseFeatureFlags refresh must be a positive duration",
      );
    }
  });
});
