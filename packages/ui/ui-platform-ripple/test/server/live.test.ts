import type { ActionContext } from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import { Action, Page, UseUi, actionsPath } from "@efkit/ui-platform";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { runtime } from "@ripple-ts/adapter-node";
import { Effect, SubscriptionRef } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import * as following from "../fixtures/following.tsrx";
import { Following } from "../fixtures/following.tsrx";
import { live } from "../fixtures/live";
import { Ticks } from "../fixtures/ticks.action";
import { serve } from "./serve";

/** The root-relative path the plugin hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-ripple/test/fixtures/following.tsrx";

@Action(Ticks)
class TicksAction {
  handle(_context: ActionContext<typeof Ticks>) {
    return live.changes();
  }
}

@Page(Following, "/live")
class LivePage {}

@Module()
@UseUi("/", { routes: [LivePage], actions: [TicksAction] })
class AppModule {}

const layer = RippleUiPlatform.layer({
  serverFunctions: {
    [entry]: Object.fromEntries(
      Object.entries(following).filter(([name]) => name.startsWith("__efkitInline")),
    ) as never,
  },
});

const body = '[[1],{"_tag":2},"live.ticks"]';
const open = (app: ReturnType<typeof serve>, signal?: AbortSignal) =>
  app.open(`${actionsPath}${runtime.hash(`${entry}#__efkitInline0`)}`, body, {
    headers: { "content-type": "application/json", "x-efkit-page": "/live" },
    ...(signal ? { signal } : {}),
  });

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const set = (value: number) => Effect.runPromise(SubscriptionRef.set(live.ref, value));

afterEach(async () => {
  live.closes = 0;
  await set(0);
});

describe("an action that returns an Effect Stream", () => {
  it("renders the first element in the shell", async () => {
    await set(5);
    const app = serve(AppModule, layer);
    try {
      const response = await app.get("/live");
      expect(response.status).toBe(200);
      expect(response.body).toContain("value 5");
      expect(response.body).not.toContain("pending");
      await settle();
      // The shell read the first element and let the stream go.
      expect(live.closes).toBe(1);
    } finally {
      await app.close();
    }
  });

  it("is answered as a stream: each element as it is produced, until the browser stops reading", async () => {
    const app = serve(AppModule, layer);
    try {
      const answer = await open(app);
      expect(answer.status).toBe(200);
      expect(answer.headers.get("content-type")).not.toContain("application/json");
      expect(await answer.read()).toBe('[1,0,"v","[0]"]\n');
      await set(7);
      expect(await answer.read()).toBe('[1,1,"v","[7]"]\n');
      expect(live.closes).toBe(0);
      await answer.close();
      await settle();
      expect(live.closes).toBe(1);
    } finally {
      await app.close();
    }
  });

  it("stops when the request aborts", async () => {
    const app = serve(AppModule, layer);
    const controller = new AbortController();
    try {
      const answer = await open(app, controller.signal);
      expect(await answer.read()).toBe('[1,0,"v","[0]"]\n');
      expect(live.closes).toBe(0);
      controller.abort();
      await settle();
      expect(live.closes).toBe(1);
      await answer.close();
    } finally {
      await app.close();
    }
  });
});
