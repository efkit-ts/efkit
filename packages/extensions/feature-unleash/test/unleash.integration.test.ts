import type { ModuleContext } from "@efkit/core";
import { createApplication } from "@efkit/app";
import { EventBus } from "@efkit/events";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { unleash } from "../src/index.js";
import { application } from "./support/application.js";
import { rollout } from "./support/rollout.js";
import { toggle } from "./support/toggle.js";
import { withUnleashApi } from "./support/unleash-api.js";

/** Answers, in an event of its own, the services both flags resolved to. */
const quote = (module: ModuleContext): Promise<[string, string]> =>
  module.get(EventBus).dispatch("checkout:quote") as Promise<[string, string]>;

/** Each client the SDK created, in creation order, and whether it was destroyed. */
const clients = vi.hoisted((): { client: unknown; destroyed: boolean }[] => []);
vi.mock("unleash-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("unleash-client")>();
  return {
    ...actual,
    Unleash: class extends actual.Unleash {
      constructor(config: ConstructorParameters<typeof actual.Unleash>[0]) {
        super(config);
        clients.push({ client: this, destroyed: false });
      }

      destroy(): void {
        clients.at(-1)!.destroyed = true;
        super.destroy();
      }
    },
  };
});

const timeout = 20_000;
const options = (url: string) => ({
  url,
  token: "sandbox-token",
  disableMetrics: true,
  refreshInterval: 100,
  timeout: 2_000,
});

describe("Unleash", () => {
  it(
    "reads the toggles with the token, evaluates them and follows a change",
    async () =>
      withUnleashApi(async (api) => {
        api.serve([
          rollout("checkout.experiment", "control"),
          toggle("payments.fast-refunds", false),
        ]);
        await Effect.runPromise(
          createApplication(
            application(unleash(options(api.url)), async (module) => {
              expect(await quote(module)).toEqual(["Control", "SlowRefund"]);
              expect(api.requests[0]).toEqual({
                path: "/api/client/features",
                authorization: "sandbox-token",
              });
              api.serve([
                rollout("checkout.experiment", "pilot"),
                toggle("payments.fast-refunds", true),
              ]);
              await vi.waitFor(
                async () => expect(await quote(module)).toEqual(["Pilot", "FastRefund"]),
                { timeout: 5_000 },
              );
            }),
          ),
        );
        expect(clients.at(-1)?.destroyed).toBe(true);
      }),
    timeout,
  );

  it(
    "fails startup when the server rejects the token, and destroys the client",
    async () =>
      withUnleashApi(async (api) => {
        api.reject(401);
        await expect(
          Effect.runPromise(
            createApplication(application(unleash(options(api.url)), () => undefined)),
          ),
        ).rejects.toThrow("responded 401");
        expect(clients.at(-1)?.destroyed).toBe(true);
      }),
    timeout,
  );
});
