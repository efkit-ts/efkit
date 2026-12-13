import type { ModuleContext } from "@efkit/core";
import type { Context, Unleash, Variant } from "unleash-client";
import { createApplication } from "@efkit/app";
import { EventBus } from "@efkit/events";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";
import { UnleashAdapter, unleash } from "../src/index.js";
import { application } from "./support/application.js";

/** Answers, in an event of its own, the services both flags resolved to. */
const quote = (module: ModuleContext): Promise<[string, string]> =>
  module.get(EventBus).dispatch("checkout:quote") as Promise<[string, string]>;

const boot = (Root: new () => unknown): Promise<void> => Effect.runPromise(createApplication(Root));

/** A client that answers what the test set and records each evaluation. */
function standIn(answer: Variant) {
  const getVariant = vi.fn((_key: string, _context: Context) => answer);
  return { client: { getVariant } as unknown as Unleash, getVariant };
}

const selected = (name: string): Variant => ({ name, enabled: true, feature_enabled: true });
const none = (enabled: boolean): Variant => ({
  name: "disabled",
  enabled: false,
  feature_enabled: enabled,
});

describe("UnleashAdapter", () => {
  it("evaluates getVariant(key, context) for a context keyed by the actor", () => {
    const { client, getVariant } = standIn(selected("pilot"));
    const attributes = { type: "com.acme.checkout.quote", subject: "checkout:quote" };
    expect(
      new UnleashAdapter(client).evaluate("checkout.experiment", {
        ...attributes,
        actor: { id: "user-1", displayname: "Ada" },
      }),
    ).toBe("pilot");
    expect(getVariant).toHaveBeenCalledWith("checkout.experiment", {
      userId: "user-1",
      properties: { ...attributes, displayname: "Ada" },
    });
  });

  it("answers whether the toggle is enabled when no variant is selected", () => {
    const answers: unknown[] = [];
    for (const answer of [none(true), none(false), selected("disabled")]) {
      answers.push(new UnleashAdapter(standIn(answer).client).evaluate("flag", {}));
    }
    expect(answers).toEqual([true, false, "disabled"]);
  });

  it("keys the context by the event's chain without an actor, and by no one in particular without either", () => {
    const { client, getVariant } = standIn(none(false));
    const adapter = new UnleashAdapter(client);
    adapter.evaluate("flag", {
      correlationid: "chain-7",
      tenantid: "acme",
      nested: { tenant: "acme" } as never,
    });
    adapter.evaluate("flag", {});
    // Only the attributes Unleash can constrain become properties.
    expect(getVariant.mock.calls.map((call) => call[1])).toEqual([
      { userId: "chain-7", properties: { correlationid: "chain-7", tenantid: "acme" } },
      { userId: "anonymous", properties: {} },
    ]);
  });

  it("destroys its client", () => {
    const destroy = vi.fn();
    new UnleashAdapter({ destroy } as unknown as Unleash).destroy();
    expect(destroy).toHaveBeenCalledOnce();
  });
});

describe("unleash", () => {
  it("rejects options without a server URL or an API token", () => {
    for (const options of [{}, { url: "https://unleash.example.com/api/" }, { token: "secret" }]) {
      expect(() => unleash(options as never)).toThrow(TypeError);
    }
  });

  it("selects the variant the client evaluates, and the default when no branch has that name", async () => {
    await boot(
      application(new UnleashAdapter(standIn(selected("pilot")).client), async (module) => {
        expect(await quote(module)).toEqual(["Pilot", "SlowRefund"]);
      }),
    );
    await boot(
      application(new UnleashAdapter(standIn(none(true)).client), async (module) => {
        expect(await quote(module)).toEqual(["Control", "FastRefund"]);
      }),
    );
  });
});
