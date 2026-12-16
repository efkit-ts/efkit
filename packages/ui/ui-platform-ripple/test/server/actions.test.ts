import type { PageModule } from "@efkit/ui-platform";
import { Module, UseLayer, UseModule, serviceKey } from "@efkit/core";
import { Page, UseUi, actionsPath } from "@efkit/ui-platform";
import { RippleUiPlatform, registerServerFunctions } from "@efkit/ui-platform-ripple";
import { runtime } from "@ripple-ts/adapter-node";
import { parse, stringify } from "devalue";
import { describe, expect, it } from "vitest";
import type { Serving } from "./serve";
import { CounterButton } from "../fixtures/actions.tsrx";
import * as actions from "../fixtures/actions.tsrx";
import { CounterService } from "../fixtures/counter-service";
import { serve } from "./serve";

/** The root-relative path Ripple's compiler hashes the fixture's server functions under. */
const entry = "/packages/ui/ui-platform-ripple/test/fixtures/actions.tsrx";

@Module()
@UseLayer(CounterService)
class CounterServices {}

/** A page whose module sees `CounterService`. */
@Page(CounterButton, "/counter")
@UseModule(CounterServices)
class CounterModule implements PageModule<number> {
  *load() {
    const counter = yield* serviceKey(CounterService);
    return counter.value;
  }
}

/** A page whose module does not. */
@Page(CounterButton, "/elsewhere")
class ElsewhereModule {}

@Module()
@UseUi({ routes: [CounterModule, ElsewhereModule] })
class AppModule {}

/** The host layer carrying the server functions, as the server entry provides it. */
const layer = RippleUiPlatform.layer({ serverFunctions: { [entry]: actions._$_server_$_ } });

/** Posts one server-function call as the browser entry does: to the platform's route, devalue arguments, the page in a header. */
const call = (app: Serving, name: string, args: unknown[], page?: string) =>
  app.post(`${actionsPath}${runtime.hash(`${entry}#${name}`)}`, stringify(args), {
    "content-type": "application/json",
    ...(page ? { "x-efkit-page": page } : {}),
  });

describe("Ripple server functions", () => {
  it("serve a page whose server function the renderer registered", async () => {
    const app = serve(AppModule, layer);
    try {
      const response = await app.get("/counter");
      expect(response.status).toBe(200);
      expect(response.body).toContain('class="count"');
    } finally {
      await app.close();
    }
  });

  it("run in the page's environment and reuse the application's service across calls", async () => {
    const app = serve(AppModule, layer);
    try {
      const first = await call(app, "bump", [-2], "/counter");
      expect(first.status).toBe(200);
      expect(parse(first.body)).toEqual({ value: 98 });
      const second = await call(app, "bump", [3], "/counter");
      expect(parse(second.body)).toEqual({ value: 101 });
      const stats = await call(app, "stats", [], "/counter");
      expect(parse(stats.body)).toEqual({ value: "counter is 101" });
    } finally {
      await app.close();
    }
  });

  it("answer a Stream as a stream: each element, produced with the page's services", async () => {
    const app = serve(AppModule, layer);
    try {
      const response = await call(app, "ticks", [], "/counter");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/x-ripple-stream");
      expect(response.body).toContain("100");
      expect(response.body).toContain("101");
      expect(response.body).toContain("102");
    } finally {
      await app.close();
    }
  });

  it("fail when the page's module cannot see the service the function reads", async () => {
    const app = serve(AppModule, layer);
    try {
      const response = await call(app, "bump", [1], "/elsewhere");
      expect(response.status).toBe(500);
      expect(JSON.parse(response.body).error).toContain("cannot access provider");
    } finally {
      await app.close();
    }
  });

  it("answer 404 for a call that names no page or no declared function", async () => {
    const app = serve(AppModule, layer);
    try {
      expect((await call(app, "bump", [1])).status).toBe(404);
      expect((await call(app, "missing", [], "/counter")).status).toBe(404);
    } finally {
      await app.close();
    }
  });

  it("refuse a cross-origin call before any function runs", async () => {
    const app = serve(AppModule, layer);
    try {
      const path = `${actionsPath}${runtime.hash(`${entry}#bump`)}`;
      const cross = await app.post(path, stringify([1]), {
        "content-type": "application/json",
        "x-efkit-page": "/counter",
        origin: "https://elsewhere.example",
      });
      expect(cross.status).toBe(403);
      const same = await app.post(path, stringify([1]), {
        "content-type": "application/json",
        "x-efkit-page": "/counter",
        origin: "http://localhost",
      });
      expect(same.status).toBe(200);
      // One bump ran: the refused call never reached the function.
      expect(parse((await call(app, "stats", [], "/counter")).body)).toEqual({
        value: "counter is 101",
      });
    } finally {
      await app.close();
    }
  });

  it("serve the functions the build registered when the host names none", async () => {
    // The build registers them from the server entry, before the host provides the platform.
    registerServerFunctions({ [entry]: actions._$_server_$_ });
    const app = serve(AppModule, RippleUiPlatform.layer());
    try {
      const response = await call(app, "bump", [1], "/counter");
      expect(response.status).toBe(200);
      expect(parse(response.body)).toEqual({ value: 101 });
    } finally {
      await app.close();
    }
  });

  it("answers with no cache, and says so when the action asked for the page to refresh", async () => {
    const app = serve(AppModule, layer);
    try {
      const plain = await call(app, "stats", [], "/counter");
      expect(plain.headers.get("cache-control")).toBe("private, no-store");
      expect(plain.headers.has("x-efkit-refresh")).toBe(false);
      const touched = await call(app, "touch", [], "/counter");
      expect(touched.status).toBe(200);
      expect(touched.headers.get("x-efkit-refresh")).toBe("1");
      // The flag belongs to one call: the next is not marked.
      expect((await call(app, "stats", [], "/counter")).headers.has("x-efkit-refresh")).toBe(false);
    } finally {
      await app.close();
    }
  });
});
