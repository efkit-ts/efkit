import type { ActionContext } from "@efkit/ui-platform";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { Action, Page, UseUi, actionsPath, refresh } from "@efkit/ui-platform";
import { RippleUiPlatform, registerServerFunctions } from "@efkit/ui-platform-ripple";
import { runtime } from "@ripple-ts/adapter-node";
import { parse, stringify } from "devalue";
import { Data, Effect, Schema } from "effect";
import { HttpServerRespondable, HttpServerResponse } from "effect/http";
import { describe, expect, it } from "vitest";
import type { Serving } from "./serve";
import * as actions from "../fixtures/actions.tsrx";
import { CounterButton } from "../fixtures/actions.tsrx";
import { Bump } from "../fixtures/bump.action";
import { counterService } from "../fixtures/counter-provider";
import { CounterService } from "../fixtures/counter-service";
import { Stats } from "../fixtures/stats.action";
import { Touch } from "../fixtures/touch.action";
import { serve } from "./serve";

/** The root-relative path the plugin hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-ripple/test/fixtures/actions.tsrx";

/** The server function the plugin compiled for the n-th `useServerAction` of the fixture. */
const inline = (index: number) => `__efkitInline${index}`;
const bump = inline(0);
const stats = inline(1);
const touch = inline(2);
const custom = inline(3);

const serverFunctions = Object.fromEntries(
  Object.entries(actions).filter(([name]) => name.startsWith("__efkitInline")),
) as never;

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

class Refuse extends Schema.TaggedClass<Refuse>()("counter.refuse", {}) {}

class Refused
  extends Data.TaggedError("Refused")<{ readonly message: string }>
  implements HttpServerRespondable.Respondable
{
  [HttpServerRespondable.symbol]() {
    return Effect.succeed(HttpServerResponse.empty({ status: 403 }));
  }
}

@Action(Refuse)
class RefuseAction {
  handle(_context: ActionContext<typeof Refuse>) {
    return Effect.fail(new Refused({ message: "Admins only" }));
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
@UseUi("/", {
  routes: [CounterPage],
  actions: [BumpAction, StatsAction, TouchAction, RefuseAction],
})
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
const layer = RippleUiPlatform.layer({ serverFunctions: { [entry]: serverFunctions } });

/** Posts one call as the browser's stub does: to the platform's route, the arguments as devalue, the page in a header. */
const call = (
  app: Serving,
  fn: string,
  args: unknown[],
  page?: string,
  headers: Record<string, string> = {},
) =>
  app.post(`${actionsPath}${runtime.hash(`${entry}#${fn}`)}`, stringify(args), {
    "content-type": "application/json",
    ...(page ? { "x-efkit-page": page } : {}),
    ...headers,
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
      expect(parse(first.body)).toEqual({ value: 98 });
      expect(
        parse((await call(app, bump, [{ _tag: "counter.bump", delta: 3 }], "/counter")).body),
      ).toEqual({ value: 101 });
      const read = await call(app, stats, [{ _tag: "counter.stats" }], "/counter");
      expect(parse(read.body)).toEqual({ value: "counter is 101" });
    } finally {
      await app.close();
    }
  });

  it("refuses an input the action's Schema cannot decode before the handler runs", async () => {
    const app = serve(AppModule, layer);
    try {
      const response = await call(app, bump, [{ _tag: "counter.bump", delta: "many" }], "/counter");
      expect(response.status).toBe(500);
      const read = await call(app, stats, [{ _tag: "counter.stats" }], "/counter");
      expect(parse(read.body)).toEqual({ value: "counter is 100" });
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
      expect(parse(elsewhere.body)).toEqual({ value: 101 });
    } finally {
      await app.close();
    }
  });

  it("answers a Respondable failure with its status and message", async () => {
    const app = serve(AppModule, layer);
    try {
      const refused = await call(app, bump, [{ _tag: "counter.refuse" }], "/counter");
      expect(refused.status).toBe(403);
      expect(JSON.parse(refused.body)).toEqual({ error: "Admins only" });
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
      expect(parse((await call(app, stats, [{ _tag: "counter.stats" }], "/counter")).body)).toEqual(
        {
          value: "counter is 101",
        },
      );
    } finally {
      await app.close();
    }
  });

  it("serves the functions the build registered when the host names none", async () => {
    // The build registers them from the server entry, before the host provides the platform.
    registerServerFunctions({ [entry]: serverFunctions });
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await call(app, bump, [{ _tag: "counter.bump", delta: 1 }], "/counter");
      expect(response.status).toBe(200);
      expect(parse(response.body)).toEqual({ value: 101 });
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
      expect(parse(response.body)).toEqual({ value: "counter is 100!" });
      // The module of this page provides no CounterService.
      expect((await call(app, custom, ["!"], "/elsewhere")).status).toBe(500);
    } finally {
      await app.close();
    }
  });
});
