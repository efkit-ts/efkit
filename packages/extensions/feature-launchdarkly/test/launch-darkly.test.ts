import type { ModuleContext } from "@efkit/core";
import type { LDClient } from "@launchdarkly/node-server-sdk";
import { createApplication } from "@efkit/app";
import { EventBus } from "@efkit/events";
import { basicLogger } from "@launchdarkly/node-server-sdk";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { LaunchDarklyAdapter, launchDarkly } from "../src/index.js";
import { application } from "./support/application.js";

/** Answers, in an event of its own, the branch the flag resolved to. */
const quote = (module: ModuleContext): Promise<string> =>
  module.get(EventBus).dispatch("checkout:quote") as Promise<string>;

const boot = (Root: new () => unknown): Promise<void> => Effect.runPromise(createApplication(Root));

/** A client that answers what the test set and records each evaluation. */
function standIn(answer: unknown) {
  const variation = vi.fn((_key: string, _context: unknown, _fallback: unknown) =>
    Promise.resolve(answer),
  );
  return { variation, client: { variation } as unknown as LDClient };
}

describe("LaunchDarklyAdapter", () => {
  it("evaluates variation(key, context, default) for a context keyed by the actor", async () => {
    const { client, variation } = standIn("pilot");
    const attributes = { type: "com.acme.checkout.quote", subject: "checkout:quote" };
    await new LaunchDarklyAdapter(client).evaluate("checkout.experiment", {
      ...attributes,
      actor: { id: "user-1", displayname: "Ada" },
    });
    expect(variation).toHaveBeenCalledWith(
      "checkout.experiment",
      { ...attributes, kind: "user", key: "user-1", name: "Ada" },
      null,
    );
  });

  it("keys the context by the event's chain without an actor, and by no one in particular without either", async () => {
    const { client, variation } = standIn(true);
    const adapter = new LaunchDarklyAdapter(client);
    await adapter.evaluate("flag", { correlationid: "chain-7" });
    await adapter.evaluate("flag", {});
    expect(variation.mock.calls.map((call) => call[1])).toEqual([
      { kind: "user", key: "chain-7", correlationid: "chain-7" },
      { kind: "user", key: "anonymous" },
    ]);
  });

  it("closes its client", () => {
    const close = vi.fn();
    new LaunchDarklyAdapter({ close } as unknown as LDClient).close();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("launchDarkly", () => {
  it("rejects an SDK key that is not a non-empty string", () => {
    for (const key of [undefined, "", 42]) {
      expect(() => launchDarkly(key as string)).toThrow(
        TypeError("launchDarkly requires an SDK key"),
      );
    }
  });

  it("creates its client when it acquires and closes it at shutdown", async () => {
    const close = vi.spyOn(LaunchDarklyAdapter.prototype, "close");
    // An offline client initializes at once and answers the default, which selects the default branch.
    await boot(
      application(
        launchDarkly("sdk-key", { offline: true, logger: basicLogger({ level: "error" }) }),
        async (module) => {
          expect(await quote(module)).toBe("Control");
        },
      ),
    );
    expect(close).toHaveBeenCalledOnce();
  });

  it("selects the branch the client evaluates", async () => {
    await boot(
      application(new LaunchDarklyAdapter(standIn("pilot").client), async (module) => {
        expect(await quote(module)).toBe("Pilot");
      }),
    );
  });
});
