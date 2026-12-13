import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { EventBus, On, UseEvents } from "@efkit/events";
import { MikroOrmDatabase, UseMikroOrm } from "@efkit/mikro-orm";
import { MikroORM, defineEntity, p } from "@mikro-orm/core";
import { SqliteDriver } from "@mikro-orm/sqlite";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { databaseFeatureFlags, UseFeatureFlags, UseFeatures } from "../src/index.js";
import { CheckoutService } from "./support/checkout-service.js";
import { CheckoutV1 } from "./support/checkout-v1.js";
import { CheckoutV2 } from "./support/checkout-v2.js";
import { Checkout } from "./support/checkout.js";
import { manualTime } from "./support/clock.js";
import { toFlags } from "./support/flag-rows.js";
import { serviceFacts } from "./support/service-facts.js";

const flagSchema = defineEntity({
  name: "FeatureFlag",
  properties: { key: p.string().primary(), value: p.string() },
});
class FeatureFlag extends flagSchema.class {}
flagSchema.setClass(FeatureFlag);

/** Answers `control` or `pilot`, the branch the flag's row names. */
@On("checkout:quote")
class Quote {
  *handle() {
    const service = yield* serviceKey(CheckoutService, this);
    return yield* service.quote();
  }
}
serviceFacts(Quote, CheckoutService);

/** Creates the table and stores its row before the adapter reads it. */
const Seeded = createToken<object>("test/seeded");

@Module()
@UseMikroOrm({ driver: SqliteDriver, entities: [FeatureFlag], dbName: ":memory:" })
@UseLayer({
  token: Seeded,
  *use() {
    const orm = yield* serviceKey(MikroORM);
    const database = yield* serviceKey(MikroOrmDatabase);
    yield* Effect.promise(() => orm.schema.create());
    yield* database.fork((em) =>
      em.insert(FeatureFlag, { key: "checkout.experiment", value: "pilot" }),
    );
    return {};
  },
})
@UseLayer(CheckoutV1)
@UseLayer(CheckoutV2)
@UseLayer(CheckoutService)
@UseFeatures({ features: [Checkout] })
class PaymentModule {}

describe("databaseFeatureFlags with MikroORM", () => {
  it("loads the rows an entity stores and reads them again once refresh has elapsed", async () => {
    const time = manualTime();
    let loads = 0;
    @Module()
    @UseFeatureFlags(function* () {
      const database = yield* serviceKey(MikroOrmDatabase);
      yield* serviceKey(Seeded);
      return {
        adapter: databaseFeatureFlags({
          load: () => {
            loads++;
            return database.fork((em) => em.findAll(FeatureFlag).then(toFlags));
          },
          refresh: "30 seconds",
        }),
      };
    })
    @UseModule(PaymentModule)
    @UseEvents({ handlers: [Quote] })
    class Root {
      async onApplicationExecute(module: ModuleContext) {
        const bus = module.get(EventBus);
        // The first evaluation answers the default while the first read runs.
        expect(await bus.dispatch("checkout:quote")).toBe("control");
        await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("pilot"));
        await Effect.runPromise(
          module
            .get(MikroOrmDatabase)
            .fork((em) =>
              em.nativeUpdate(FeatureFlag, { key: "checkout.experiment" }, { value: "control" }),
            ),
        );
        time.advance(30_000);
        // Stale: this evaluation starts a read and still answers from the flags it holds.
        expect(await bus.dispatch("checkout:quote")).toBe("pilot");
        await vi.waitFor(() => expect(loads).toBe(2));
        await vi.waitFor(async () => expect(await bus.dispatch("checkout:quote")).toBe("control"));
      }
    }
    await Effect.runPromise(createApplication(Root));
    vi.restoreAllMocks();
  });
});
