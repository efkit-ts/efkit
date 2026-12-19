import type { ActionContext } from "@efkit/ui-platform";
import { Module } from "@efkit/core";
import { Action, actionsPath, Page, UseUi } from "@efkit/ui-platform";
import { ReactUiPlatform } from "@efkit/ui-platform-react";
import { actionHash } from "@efkit/vite";
import { Effect, SubscriptionRef } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import * as following from "../fixtures/following.tsx";
import { Following } from "../fixtures/following.tsx";
import { live } from "../fixtures/live";
import { Ticks } from "../fixtures/ticks.action";
import { serve } from "./serve";

/** The root-relative path the plugin hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-react/test/fixtures/following.tsx";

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

const layer = ReactUiPlatform.layer({
  serverFunctions: {
    [entry]: Object.fromEntries(
      Object.entries(following).filter(([name]) => name.startsWith("__efkitInline")),
    ) as never,
  },
});

const call = (name: string) => `${actionsPath}${actionHash(entry, name)}`;

const body = '[[1],{"_tag":2},"live.ticks"]';
const open = (app: ReturnType<typeof serve>, signal?: AbortSignal) =>
  app.open(call("__efkitInline0"), body, {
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
  it("renders the page as the browser's effect starts following, so the server shows the initial value", async () => {
    const app = serve(AppModule, layer);
    try {
      const response = await app.get("/live");
      expect(response.status).toBe(200);
      expect(response.body).toContain("pending");
      await settle();
      expect(live.closes).toBe(0);
    } finally {
      await app.close();
    }
  });

  it("is answered as NDJSON: each element as it is produced, until the browser stops reading", async () => {
    const app = serve(AppModule, layer);
    try {
      const answer = await open(app);
      expect(answer.status).toBe(200);
      expect(answer.headers.get("content-type")).toBe("application/x-ndjson");
      expect(await answer.read()).toBe("[0]\n");
      await set(7);
      expect(await answer.read()).toBe("[7]\n");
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
      expect(await answer.read()).toBe("[0]\n");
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
