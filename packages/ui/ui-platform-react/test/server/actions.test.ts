import type { ActionContext, ServerFunctions } from "@efkit/ui-platform";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { Action, Page, UseUi, actionsPath, refresh } from "@efkit/ui-platform";
import { ReactUiPlatform, registerServerFunctions } from "@efkit/ui-platform-react";
import { createClientEnvironment } from "@efkit/ui-platform/hydration";
import { actionHash } from "@efkit/vite";
import { parse, stringify } from "devalue";
import { Data, Effect, Layer, SubscriptionRef } from "effect";
import { HttpServerRespondable, HttpServerResponse } from "effect/http";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import type { Serving } from "./serve";
import { reactActions } from "../../src/services/react-actions.js";
import * as actions from "../fixtures/actions.tsx";
import { CounterButton } from "../fixtures/actions.tsx";
import { Bump } from "../fixtures/bump.action";
import { counterService } from "../fixtures/counter-provider";
import { CounterService } from "../fixtures/counter-service";
import { live } from "../fixtures/live";
import { Stats } from "../fixtures/stats.action";
import { Touch } from "../fixtures/touch.action";
import { serve } from "./serve";

/** The root-relative path the plugin hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-react/test/fixtures/actions.tsx";

/** The server function the plugin compiled for the n-th call of a hook in the fixture. */
const inline = (index: number) => `__efkitInline${index}`;
const bump = inline(0);
const stats = inline(1);
const touch = inline(2);
const custom = inline(3);

const serverFunctions = Object.fromEntries(
  Object.entries(actions).filter(([name]) => name.startsWith("__efkitInline")),
) as ServerFunctions[string];

@Action(Bump)
class BumpAction {
  *handle({ payload }: ActionContext<typeof Bump>) {
    return (yield* CounterService).bump(payload.delta);
  }
}

@Action(Stats)
class StatsAction {
  *handle(_context: ActionContext<typeof Stats>) {
    return (yield* CounterService).describe();
  }
}

@Action(Touch)
class TouchAction {
  *handle(_context: ActionContext<typeof Touch>) {
    yield* Effect.sleep("1 millis");
    refresh();
  }
}

/** A page whose module provides `CounterService` and lists the actions. */
@Page(CounterButton, "/counter")
class CounterPage {
  *handle() {
    return (yield* CounterService).value;
  }
}

@Module()
@UseLayer(counterService)
@UseUi("/", { routes: [CounterPage], actions: [BumpAction, StatsAction, TouchAction] })
class CounterModule {}

/** A page whose module lists no action. */
@Page(CounterButton, "/elsewhere")
class ElsewherePage {}

@Module()
@UseUi("/", { routes: [ElsewherePage] })
class ElsewhereModule {}

@Module()
@UseModule(CounterModule)
@UseModule(ElsewhereModule)
class AppModule {}

/** The host layer carrying the server functions, as the server entry provides it. */
const layer = ReactUiPlatform.layer({ serverFunctions: { [entry]: serverFunctions } });

/** Posts one call as the browser's request does: to the platform's route, the arguments as devalue, the page in a header. */
const call = (
  app: Serving,
  fn: string,
  args: unknown[],
  page?: string,
  headers: Record<string, string> = {},
) =>
  app.post(`${actionsPath}${actionHash(entry, fn)}`, stringify(args), {
    "content-type": "application/json",
    ...(page ? { "x-efkit-page": page } : {}),
    ...headers,
  });

describe("the wire of a server function", () => {
  const environment = createClientEnvironment(Layer.empty);
  const request = (args: unknown[], signal?: AbortSignal) =>
    new Request("http://localhost/nowhere", {
      method: "POST",
      body: stringify(args as never),
      ...(signal ? { signal } : {}),
    });

  it("answers one value as devalue text, with Date and Set as they were", async () => {
    const call = reactActions({
      "/a.tsx": {
        __efkitInline0: ((when: Date) => ({ when, tags: new Set(["a"]) })) as never,
      },
    });
    const response = await call(
      actionHash("/a.tsx", "__efkitInline0"),
      request([new Date(0)]),
      await environment,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain");
    expect(parse(await response.text())).toEqual({ when: new Date(0), tags: new Set(["a"]) });
  });

  it("answers a Stream as NDJSON, each element as it is produced, and stops it when the reader stops", async () => {
    const call = reactActions({ "/a.tsx": { __efkitInline0: (() => live.changes()) as never } });
    const response = await call(
      actionHash("/a.tsx", "__efkitInline0"),
      request([]),
      await environment,
    );
    expect(response.headers.get("content-type")).toBe("application/x-ndjson");
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    expect(decoder.decode((await reader.read()).value)).toBe("[0]\n");
    await Effect.runPromise(SubscriptionRef.set(live.ref, 7));
    expect(decoder.decode((await reader.read()).value)).toBe("[7]\n");
    expect(live.closes).toBe(0);
    await reader.cancel();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(live.closes).toBe(1);
  });

  it("is not found for an id nobody declared, and for a call that names no page", async () => {
    const call = reactActions({ "/a.tsx": { __efkitInline0: (() => 1) as never } });
    const id = actionHash("/a.tsx", "__efkitInline0");
    expect((await call("ffffffff", request([]), await environment)).status).toBe(404);
    expect((await call(id, request([]), undefined)).status).toBe(404);
  });

  it("answers a tagged failure with its message and any other failure generically", async () => {
    class NoUser extends Data.TaggedError("NoUser")<{ readonly message: string }> {}
    class Denied
      extends Data.TaggedError("Denied")<{ readonly message: string }>
      implements HttpServerRespondable.Respondable
    {
      [HttpServerRespondable.symbol]() {
        return Effect.succeed(HttpServerResponse.empty({ status: 403 }));
      }
    }
    const call = reactActions({
      "/a.tsx": {
        __efkitInline0: (() => Effect.fail(new NoUser({ message: "No user 9" }))) as never,
        __efkitInline1: (() => {
          throw new Error("Connection refused at 10.0.0.7");
        }) as never,
        __efkitInline2: (() => Effect.fail(new Denied({ message: "Admins only" }))) as never,
      },
    });
    const answer = async (name: string) => {
      const response = await call(actionHash("/a.tsx", name), request([]), await environment);
      return { status: response.status, body: JSON.parse(await response.text()) as unknown };
    };
    expect(await answer("__efkitInline0")).toEqual({ status: 500, body: { error: "No user 9" } });
    expect(await answer("__efkitInline1")).toEqual({
      status: 500,
      body: { error: "Internal server error" },
    });
    expect(await answer("__efkitInline2")).toEqual({
      status: 403,
      body: { error: "Admins only" },
    });
  });

  afterAll(async () => {
    await (await environment).dispose();
  });
});

describe("useDispatcher compiled into a server function", () => {
  it("serves a page whose component calls it", async () => {
    const app = serve(AppModule, layer);
    try {
      const response = await app.get("/counter");
      expect(response.status).toBe(200);
      expect(response.body).toContain('class="count"');
    } finally {
      await app.close();
    }
  });

  it("dispatches the action in the page's module, and reuses its service across calls", async () => {
    const app = serve(AppModule, layer);
    try {
      const first = await call(app, bump, [{ _tag: "counter.bump", delta: -2 }], "/counter");
      expect(first.status).toBe(200);
      expect(parse(first.body)).toBe(98);
      expect(
        parse((await call(app, bump, [{ _tag: "counter.bump", delta: 3 }], "/counter")).body),
      ).toBe(101);
      expect(parse((await call(app, stats, [{ _tag: "counter.stats" }], "/counter")).body)).toBe(
        "counter is 101",
      );
    } finally {
      await app.close();
    }
  });

  it("refuses an input the action's Schema cannot decode before the handler runs", async () => {
    const app = serve(AppModule, layer);
    try {
      const response = await call(app, bump, [{ _tag: "counter.bump", delta: "many" }], "/counter");
      expect(response.status).toBe(500);
      expect(JSON.parse(response.body).error).toBeTruthy();
      expect(parse((await call(app, stats, [{ _tag: "counter.stats" }], "/counter")).body)).toBe(
        "counter is 100",
      );
    } finally {
      await app.close();
    }
  });

  it("dispatches an action another module lists, from a page whose module lists none", async () => {
    const app = serve(AppModule, layer);
    try {
      // A layout or slot component calls its action from whatever page it renders in.
      const elsewhere = await call(app, bump, [{ _tag: "counter.bump", delta: 1 }], "/elsewhere");
      expect(elsewhere.status).toBe(200);
      expect(parse(elsewhere.body)).toBe(101);
    } finally {
      await app.close();
    }
  });

  it("fails for a name nobody declared", async () => {
    const app = serve(AppModule, layer);
    try {
      const missing = await call(app, bump, [{ _tag: "counter.missing" }], "/counter");
      expect(missing.status).toBe(500);
      expect(JSON.parse(missing.body).error).toBe("Internal server error");
    } finally {
      await app.close();
    }
  });

  it("answers 404 for a call that names no page or no declared function", async () => {
    const app = serve(AppModule, layer);
    try {
      expect((await call(app, bump, [{ _tag: "counter.bump", delta: 1 }])).status).toBe(404);
      expect(
        (await call(app, "missing", [{ _tag: "counter.bump", delta: 1 }], "/counter")).status,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("refuses a cross-origin call before any function runs", async () => {
    const app = serve(AppModule, layer);
    try {
      const cross = await call(app, bump, [{ _tag: "counter.bump", delta: 1 }], "/counter", {
        origin: "https://elsewhere.example",
      });
      expect(cross.status).toBe(403);
      const same = await call(app, bump, [{ _tag: "counter.bump", delta: 1 }], "/counter", {
        origin: "http://localhost",
      });
      expect(same.status).toBe(200);
      // One bump ran: the refused call never reached the function.
      expect(parse((await call(app, stats, [{ _tag: "counter.stats" }], "/counter")).body)).toBe(
        "counter is 101",
      );
    } finally {
      await app.close();
    }
  });

  it("serves the functions the build registered when the host names none", async () => {
    // The build registers them from the server entry, before the host provides the platform.
    registerServerFunctions({ [entry]: serverFunctions });
    const app = serve(AppModule, ReactUiPlatform.layer());
    try {
      const response = await call(app, bump, [{ _tag: "counter.bump", delta: 1 }], "/counter");
      expect(response.status).toBe(200);
      expect(parse(response.body)).toBe(101);
    } finally {
      await app.close();
    }
  });

  it("answers with no cache, and says so when the action asked for the page to refresh", async () => {
    const app = serve(AppModule, layer);
    try {
      const plain = await call(app, stats, [{ _tag: "counter.stats" }], "/counter");
      expect(plain.headers.get("cache-control")).toBe("private, no-store");
      expect(plain.headers.has("x-efkit-refresh")).toBe(false);
      const touched = await call(app, touch, [{ _tag: "counter.touch" }], "/counter");
      expect(touched.status).toBe(200);
      expect(touched.headers.get("x-efkit-refresh")).toBe("1");
      // The flag belongs to one call: the next is not marked.
      expect(
        (await call(app, stats, [{ _tag: "counter.stats" }], "/counter")).headers.has(
          "x-efkit-refresh",
        ),
      ).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("runs a custom useServerAction function in the page's module", async () => {
    const app = serve(AppModule, layer);
    try {
      const response = await call(app, custom, ["!"], "/counter");
      expect(response.status).toBe(200);
      expect(parse(response.body)).toBe("counter is 100!");
      // The module of this page provides no CounterService.
      expect((await call(app, custom, ["!"], "/elsewhere")).status).toBe(500);
    } finally {
      await app.close();
    }
  });
});

afterEach(async () => {
  live.closes = 0;
  await Effect.runPromise(SubscriptionRef.set(live.ref, 0));
});
