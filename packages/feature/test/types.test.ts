import type { FeatureFlagRow } from "@efkit/feature";
import type { UseFeatureFlagsOptions } from "@efkit/feature";
import { createToken } from "@efkit/core/extension";
import { it } from "vitest";
import {
  databaseFeatureFlags,
  Feature,
  featureKey,
  UseFeatureFlags,
  UseFeatures,
} from "../src/index.js";
import { CheckoutV1 } from "./support/checkout-v1.js";
import { CheckoutV2 } from "./support/checkout-v2.js";
import { Checkout } from "./support/checkout.js";
import { PilotCheckout } from "./support/pilot-checkout.js";
import { serviceFacts } from "./support/service-facts.js";

/** Reads `value` as `T`: the test type-checks only when `T` is assignable to it and from it. */
function exact<T>(value: T): T {
  return value;
}

it("infers the branch a feature resolves to from its declaration", () => {
  class On {}
  class Off {}
  const Pilot = createToken<PilotCheckout>("pilot");
  const Enabled = Feature.enable("flag", On, Off);
  const Mixed = Feature.variant("mixed", {
    variants: { pilot: Pilot, control: CheckoutV1 },
    default: "control",
  });
  class Service {
    *read() {
      const checkout = exact<CheckoutV1 | CheckoutV2 | PilotCheckout>(
        yield* featureKey(Checkout, this),
      );
      const enabled = exact<On | Off>(yield* featureKey(Enabled, this));
      const mixed = exact<PilotCheckout | CheckoutV1>(yield* featureKey(Mixed, this));
      return [checkout, enabled, mixed];
    }
  }
  serviceFacts(Service, Checkout, Enabled, Mixed);
  const flags: UseFeatureFlagsOptions = {
    adapter: databaseFeatureFlags({ load: () => [] as FeatureFlagRow[] }),
  };
  const declarations = [
    UseFeatures({ features: [Checkout, Enabled, Mixed] }),
    UseFeatureFlags(flags),
  ];
  return [Service, declarations];
});

/** What the types reject. It is never called: the compiler is the test. */
function notTyped(): void {
  class Service {
    *read() {
      // @ts-expect-error a feature resolves to any of its branches
      exact<CheckoutV1>(yield* featureKey(Checkout, this));
      // @ts-expect-error the token of a declared feature
      featureKey("checkout", this);
    }
  }
  class On {}
  Feature.variant("flag", {
    variants: { on: On },
    // @ts-expect-error the default names one of the branches
    default: "off",
  });
  // @ts-expect-error a branch's instance is not a feature
  UseFeatures({ features: [new CheckoutV1()] });
  // @ts-expect-error the options name an adapter
  UseFeatureFlags({ adapter: {} });
  void Service;
}

void notTyped;
